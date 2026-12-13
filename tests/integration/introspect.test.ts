import { describe, expect, it } from 'vitest';
import { modelFromTables } from '../../src/migrate/from-tables.js';
import { introspect } from '../../src/migrate/introspect.js';
import type { SchemaModel } from '../../src/migrate/model.js';
import { allTables } from '../fixtures/tables.js';
import { db, useDatabase } from './helpers.js';

useDatabase();

// PostgreSQL names constraints and lists them in its own order, so sort before comparing.
function inStableOrder(schema: SchemaModel): SchemaModel {
  const byJson = <T>(items: T[]) => [...items].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  return {
    tables: [...schema.tables]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((table) => ({ ...table, unique: byJson(table.unique), foreignKeys: byJson(table.foreignKeys) })),
  };
}

describe('introspect against PostgreSQL', () => {
  it('describes freshly created tables exactly like the code does', async () => {
    const fromDatabase = await introspect(db.sql);
    const fromCode = modelFromTables(Object.values(allTables));
    expect(inStableOrder(fromDatabase)).toEqual(inStableOrder(fromCode));
  });

  it('reads tables that were not created by SafeORM', async () => {
    await db.sql('DROP TABLE IF EXISTS introspect_extra, introspect_parent');
    await db.sql('DROP VIEW IF EXISTS introspect_view');
    try {
      await db.sql('CREATE TABLE introspect_parent (id integer PRIMARY KEY)');
      await db.sql(`
        CREATE TABLE introspect_extra (
          id serial PRIMARY KEY,
          qty integer NOT NULL DEFAULT -1,
          meta jsonb DEFAULT '{"b": 2, "a": 1}',
          label varchar(255) DEFAULT 'x',
          price numeric(10, 2),
          a text,
          b text,
          parent_id integer DEFAULT 1 REFERENCES introspect_parent (id) ON DELETE SET DEFAULT,
          UNIQUE (a, b)
        )`);
      await db.sql('CREATE VIEW introspect_view AS SELECT 1 AS x');

      const { tables } = await introspect(db.sql);
      expect(tables.find((t) => t.name === 'introspect_view')).toBeUndefined();

      const extra = tables.find((t) => t.name === 'introspect_extra')!;
      expect(extra.columns).toEqual([
        { name: 'id', type: 'integer', nullable: false, default: `nextval('introspect_extra_id_seq'::regclass)`, identity: false },
        { name: 'qty', type: 'integer', nullable: false, default: '-1', identity: false },
        { name: 'meta', type: 'jsonb', nullable: true, default: `'{"a":1,"b":2}'`, identity: false },
        { name: 'label', type: 'character varying(255)', nullable: true, default: `'x'`, identity: false },
        { name: 'price', type: 'numeric(10,2)', nullable: true, default: null, identity: false },
        { name: 'a', type: 'text', nullable: true, default: null, identity: false },
        { name: 'b', type: 'text', nullable: true, default: null, identity: false },
        { name: 'parent_id', type: 'integer', nullable: true, default: '1', identity: false },
      ]);
      expect(extra.primaryKey).toEqual(['id']);
      expect(extra.unique).toEqual([['a', 'b']]);
      expect(extra.foreignKeys).toEqual([
        { columns: ['parent_id'], refTable: 'introspect_parent', refColumns: ['id'], onDelete: 'set default' },
      ]);
    } finally {
      await db.sql('DROP VIEW IF EXISTS introspect_view');
      await db.sql('DROP TABLE IF EXISTS introspect_extra, introspect_parent');
    }
  });

  it('only looks at the schema it was asked about', async () => {
    await db.sql('DROP SCHEMA IF EXISTS introspect_other CASCADE');
    try {
      await db.sql('CREATE SCHEMA introspect_other');
      await db.sql('CREATE TABLE introspect_other.thing (id integer)');

      expect((await introspect(db.sql)).tables.map((t) => t.name)).not.toContain('thing');
      expect((await introspect(db.sql, 'introspect_other')).tables.map((t) => t.name)).toEqual(['thing']);
    } finally {
      await db.sql('DROP SCHEMA IF EXISTS introspect_other CASCADE');
    }
  });

  it('returns nothing for a schema without tables', async () => {
    expect(await introspect(db.sql, 'no_such_schema')).toEqual({ tables: [] });
  });

  it('works inside a transaction and sees tables created in it', async () => {
    await db.transaction(async (t) => {
      await t.sql('CREATE TABLE introspect_in_tx (id integer NOT NULL)');
      const { tables } = await introspect(t.sql);
      expect(tables.find((x) => x.name === 'introspect_in_tx')?.columns[0]).toMatchObject({ name: 'id', nullable: false });
      throw new Error('roll back');
    }).catch(() => {});
    expect((await introspect(db.sql)).tables.map((t) => t.name)).not.toContain('introspect_in_tx');
  });
});
