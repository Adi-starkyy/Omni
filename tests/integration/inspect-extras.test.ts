import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeDatabase,
  introspect,
  listDatabases,
  listSchemas,
  readChecks,
  readComments,
  readEnums,
  readIndexes,
  readPartitionedTables,
  readTableStats,
  readViews,
  typeParts,
} from '../../src/index.js';
import { db, useDatabase } from './helpers.js';

useDatabase();

// Everything here lives in its own schema, so it never touches the tables of the other tests.
const S = 'extras_demo';

beforeEach(async () => {
  await db.sql(`DROP SCHEMA IF EXISTS ${S} CASCADE`);
  await db.sql(`CREATE SCHEMA ${S}`);
  await db.sql(`CREATE TYPE ${S}.mood AS ENUM ('sad', 'ok', 'happy')`);
  await db.sql(`CREATE TABLE ${S}.people (
    id integer PRIMARY KEY,
    email varchar(120) NOT NULL UNIQUE,
    price numeric(10,2),
    age integer CONSTRAINT age_not_negative CHECK (age >= 0),
    feeling ${S}.mood
  )`);
  await db.sql(`CREATE INDEX people_age_idx ON ${S}.people (age)`);
  await db.sql(`CREATE INDEX people_lower_email_idx ON ${S}.people (lower(email))`);
  await db.sql(`CREATE VIEW ${S}.adults AS SELECT id, email FROM ${S}.people WHERE age >= 18`);
  await db.sql(`CREATE MATERIALIZED VIEW ${S}.adult_count AS SELECT count(*) AS n FROM ${S}.people`);
  await db.sql(`COMMENT ON TABLE ${S}.people IS 'Everyone we know'`);
  await db.sql(`COMMENT ON COLUMN ${S}.people.email IS 'Login address'`);
  await db.sql(`CREATE TABLE ${S}.events (id integer, at date NOT NULL) PARTITION BY RANGE (at)`);
  await db.sql(`CREATE TABLE ${S}.events_2024 PARTITION OF ${S}.events FOR VALUES FROM ('2024-01-01') TO ('2025-01-01')`);
  await db.sql(`INSERT INTO ${S}.people (id, email, age) VALUES (1, 'a@x.com', 20), (2, 'b@x.com', 10), (3, 'c@x.com', 30)`);
});

afterEach(async () => {
  await db.sql(`DROP SCHEMA IF EXISTS ${S} CASCADE`);
});

describe('listing databases and schemas', () => {
  it('lists the database we are connected to, with its size', async () => {
    const databases = await listDatabases(db.sql);
    const current = databases.find((d) => d.name === 'safeorm_test');
    expect(current?.sizeBytes).toBeGreaterThan(0);
    expect(databases.map((d) => d.name)).not.toContain('template0');
  });

  it('lists schemas without the ones PostgreSQL owns', async () => {
    const schemas = await listSchemas(db.sql);
    expect(schemas).toContain('public');
    expect(schemas).toContain(S);
    expect(schemas.some((name) => name.startsWith('pg_') || name === 'information_schema')).toBe(false);
  });
});

describe('table sizes and row counts', () => {
  it('reads sizes and real row counts for tables nobody registered', async () => {
    const stats = await readTableStats(db.sql, S, { exact: true });
    const people = stats.find((t) => t.name === 'people')!;
    expect(people.rows).toBe(3);
    expect(people.totalBytes).toBeGreaterThanOrEqual(people.tableBytes + people.indexBytes);
    expect(people.indexBytes).toBeGreaterThan(0);
  });

  it('gives only an estimate unless exact is asked for', async () => {
    const people = (await readTableStats(db.sql, S)).find((t) => t.name === 'people')!;
    expect(people).not.toHaveProperty('rows');
    expect(people.estimatedRows === null || people.estimatedRows >= 0).toBe(true);
  });
});

describe('what introspect() leaves out', () => {
  it('reads views, including materialized ones', async () => {
    const views = await readViews(db.sql, S);
    expect(views.map((v) => [v.name, v.materialized])).toEqual([
      ['adult_count', true],
      ['adults', false],
    ]);
    expect(views.find((v) => v.name === 'adults')?.definition).toMatch(/SELECT/i);
  });

  it('reads indexes, and says which belong to a constraint', async () => {
    const indexes = (await readIndexes(db.sql, S)).filter((i) => i.table === 'people');
    const byName = Object.fromEntries(indexes.map((i) => [i.name, i]));
    expect(byName.people_pkey).toMatchObject({ primary: true, unique: true, backsConstraint: true, columns: ['id'], method: 'btree' });
    expect(byName.people_email_key).toMatchObject({ unique: true, backsConstraint: true, columns: ['email'] });
    expect(byName.people_age_idx).toMatchObject({ unique: false, backsConstraint: false, columns: ['age'] });
    expect(byName.people_age_idx.definition).toMatch(/^CREATE INDEX people_age_idx ON/);
    expect(byName.people_lower_email_idx.columns).toEqual([]); // an expression index has no plain column
  });

  it('reads check constraints', async () => {
    const checks = await readChecks(db.sql, S);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ table: 'people', name: 'age_not_negative' });
    expect(checks[0].definition).toMatch(/age >= 0/);
  });

  it('reads enum types', async () => {
    expect(await readEnums(db.sql, S)).toEqual([{ name: 'mood', values: ['sad', 'ok', 'happy'] }]);
  });

  it('reads comments on tables and columns', async () => {
    expect(await readComments(db.sql, S)).toEqual([
      { table: 'people', column: null, comment: 'Everyone we know' },
      { table: 'people', column: 'email', comment: 'Login address' },
    ]);
  });

  it('reads partitioned tables', async () => {
    expect(await readPartitionedTables(db.sql, S)).toEqual([{ name: 'events', key: 'RANGE (at)', partitions: ['events_2024'] }]);
  });
});

describe('types in a usable form', () => {
  it('introspect() gives types that typeParts() can take apart', async () => {
    const people = (await introspect(db.sql, S)).tables.find((t) => t.name === 'people')!;
    const type = (name: string) => people.columns.find((c) => c.name === name)!.type;
    expect(typeParts(type('email'))).toEqual({ base: 'varchar', length: 120, array: false });
    expect(typeParts(type('price'))).toEqual({ base: 'numeric', precision: 10, scale: 2, array: false });
  });
});

describe('describeDatabase', () => {
  it('returns everything about a schema in one object', async () => {
    const all = await describeDatabase(db.sql, S);
    expect(all.schema).toBe(S);
    expect(all.model.tables.map((t) => t.name)).toContain('people');
    expect(all.views).toHaveLength(2);
    expect(all.checks).toHaveLength(1);
    expect(all.enums).toHaveLength(1);
    expect(all.partitionedTables).toHaveLength(1);
    expect(all.stats.map((s) => s.name)).toContain('people');
  });
});
