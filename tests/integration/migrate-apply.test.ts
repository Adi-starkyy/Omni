import { afterEach, describe, expect, it } from 'vitest';
import { buildChangeSql } from '../../src/migrate/change-sql.js';
import { diff } from '../../src/migrate/diff.js';
import { introspect, readConstraintNames } from '../../src/migrate/introspect.js';
import type { SchemaModel, TableModel } from '../../src/migrate/model.js';
import { UnsafeOperationError } from '../../src/index.js';
import { db, seedUsers, useDatabase } from './helpers.js';

useDatabase();

const DEMO = 'mig_demo';
const only = (model: SchemaModel): SchemaModel => ({ tables: model.tables.filter((t) => t.name === DEMO) });

afterEach(async () => {
  await db.sql(`DROP TABLE IF EXISTS ${DEMO}`);
  await db.sql(`DROP TABLE IF EXISTS ${DEMO}_new`);
});

describe('applying a diff to PostgreSQL', () => {
  it('changes a live table until nothing is left to change', async () => {
    await db.sql(`CREATE TABLE ${DEMO} (
      id integer PRIMARY KEY,
      old_col text,
      email varchar(50),
      score integer,
      CONSTRAINT custom_unique_name UNIQUE (email)
    )`);
    await db.sql(`INSERT INTO ${DEMO} (id, email, score) VALUES (1, 'a@x.com', 5)`);

    const want: TableModel = {
      name: DEMO,
      columns: [
        { name: 'id', type: 'integer', nullable: false, default: null, identity: false },
        { name: 'email', type: 'varchar(255)', nullable: false, default: null, identity: false }, // longer, now required
        { name: 'score', type: 'bigint', nullable: true, default: '0', identity: false }, // retyped, new default
        { name: 'nick', type: 'text', nullable: true, default: null, identity: false }, // new column
      ],
      primaryKey: ['id'],
      unique: [], // the unique rule goes away
      foreignKeys: [],
    };

    const have = only(await introspect(db.sql));
    const names = await readConstraintNames(db.sql);
    for (const sql of buildChangeSql(diff({ tables: [want] }, have), names)) await db.sql(sql);

    const after = only(await introspect(db.sql));
    expect(diff({ tables: [want] }, after)).toEqual([]);
    // The row is still there, and its number was converted.
    const { rows } = await db.sql(`SELECT email, score FROM ${DEMO}`);
    expect(rows).toEqual([{ email: 'a@x.com', score: '5' }]);
  });

  it('creates a new table', async () => {
    const want: TableModel = {
      name: `${DEMO}_new`,
      columns: [
        { name: 'id', type: 'integer', nullable: false, default: null, identity: true },
        { name: 'label', type: 'text', nullable: false, default: `'x'`, identity: false },
      ],
      primaryKey: ['id'],
      unique: [['label']],
      foreignKeys: [],
    };
    for (const sql of buildChangeSql(diff({ tables: [want] }, { tables: [] }))) await db.sql(sql);
    const created = (await introspect(db.sql)).tables.find((t) => t.name === want.name);
    expect(created).toEqual(want);
  });
});

describe('renaming with renamedFrom', () => {
  afterEach(async () => {
    await db.sql(`DROP TABLE IF EXISTS ${DEMO}_kid`);
    await db.sql(`DROP TABLE IF EXISTS ${DEMO}_renamed`);
  });

  it('renames a table and a column and keeps the data, the unique rule and the foreign key', async () => {
    await db.sql(`CREATE TABLE ${DEMO} (id integer PRIMARY KEY, name text UNIQUE)`);
    await db.sql(`CREATE TABLE ${DEMO}_kid (id integer PRIMARY KEY, parent_id integer REFERENCES ${DEMO} (id) ON DELETE CASCADE)`);
    await db.sql(`INSERT INTO ${DEMO} VALUES (1, 'asha')`);
    await db.sql(`INSERT INTO ${DEMO}_kid VALUES (1, 1)`);

    const have = await introspect(db.sql);
    const parent = have.tables.find((t) => t.name === DEMO)!;
    const kid = have.tables.find((t) => t.name === `${DEMO}_kid`)!;
    const want: SchemaModel = {
      tables: [
        {
          ...parent,
          name: `${DEMO}_renamed`,
          renamedFrom: DEMO,
          columns: parent.columns.map((c) => (c.name === 'name' ? { ...c, name: 'full_name', renamedFrom: 'name' } : c)),
          unique: [['full_name']],
        },
        { ...kid, foreignKeys: kid.foreignKeys.map((k) => ({ ...k, refTable: `${DEMO}_renamed` })) },
      ],
    };

    const changes = diff(want, { tables: have.tables.filter((t) => t.name.startsWith(DEMO)) });
    expect(changes.map((c) => c.kind)).toEqual(['renameTable', 'renameColumn']);
    for (const sql of buildChangeSql(changes, await readConstraintNames(db.sql))) await db.sql(sql);

    const { rows } = await db.sql(`SELECT full_name FROM ${DEMO}_renamed`);
    expect(rows).toEqual([{ full_name: 'asha' }]);
    const after = await introspect(db.sql);
    expect(diff(want, { tables: after.tables.filter((t) => t.name.startsWith(DEMO)) })).toEqual([]);
    expect((await db.sql(`SELECT count(*)::int AS n FROM ${DEMO}_kid`)).rows).toEqual([{ n: 1 }]);
  });
});

describe('truncate', () => {
  it('empties the table, and refuses without everything: true', async () => {
    await seedUsers();
    expect(await db.users.count()).toBeGreaterThan(0);
    await expect(db.users.truncate({} as never)).rejects.toThrow(UnsafeOperationError);
    expect(await db.users.count()).toBeGreaterThan(0);

    await db.users.truncate({ everything: true, cascade: true });
    expect(await db.users.count()).toBe(0);
  });
});
