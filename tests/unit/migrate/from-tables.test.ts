import { describe, expect, it } from 'vitest';
import { defineTable, type Table } from '../../../src/index.js';
import { modelFromTables } from '../../../src/migrate/from-tables.js';
import type { TableModel } from '../../../src/migrate/model.js';
import { bulk, members, notes, posts, teams, users } from '../../fixtures/tables.js';

const all: Table[] = [users, posts, notes, bulk, teams, members];

function modelOf(name: string, tables: Table[] = all): TableModel {
  const table = modelFromTables(tables).tables.find((t) => t.name === name);
  if (!table) throw new Error(`no model for ${name}`);
  return table;
}

describe('modelFromTables', () => {
  it('keeps the tables in the order they were given', () => {
    expect(modelFromTables(all).tables.map((t) => t.name)).toEqual(['users', 'posts', 'notes', 'bulk', 'teams', 'members']);
  });

  it('describes columns with database names, types and nullability', () => {
    expect(modelOf('users').columns).toEqual([
      { name: 'id', type: 'uuid', nullable: false, default: 'gen_random_uuid()', identity: false },
      { name: 'email', type: 'text', nullable: false, default: null, identity: false },
      { name: 'name', type: 'text', nullable: false, default: null, identity: false },
      { name: 'age', type: 'integer', nullable: true, default: null, identity: false },
      { name: 'is_active', type: 'boolean', nullable: false, default: 'true', identity: false },
      { name: 'created_at', type: 'timestamptz', nullable: false, default: 'now()', identity: false },
    ]);
  });

  it('uses the column override instead of snake_case', () => {
    const columns = modelOf('notes').columns.map((c) => c.name);
    expect(columns).toContain('code');
    expect(columns).not.toContain('short_code');
  });

  it('keeps requiredOnCreate fields nullable, because it is not a database rule', () => {
    expect(modelOf('notes').columns.find((c) => c.name === 'summary')?.nullable).toBe(true);
  });

  it('maps every field type to its PostgreSQL type', () => {
    const types = Object.fromEntries(modelOf('notes').columns.map((c) => [c.name, c.type]));
    expect(types).toMatchObject({ id: 'uuid', title: 'text', data: 'jsonb', price: 'numeric', views: 'bigint', day: 'date' });
  });

  it('describes keys and unique constraints', () => {
    const model = modelOf('users');
    expect(model.primaryKey).toEqual(['id']);
    expect(model.unique).toEqual([['email']]);
    expect(modelOf('notes').unique).toEqual([]);
  });

  it('has an empty primary key when the table has none', () => {
    const table = defineTable({ name: 'logs', fields: { line: { type: 'text' } } });
    expect(modelOf('logs', [table]).primaryKey).toEqual([]);
  });

  it('marks integer auto fields as identity columns without a default', () => {
    expect(modelOf('bulk').columns[0]).toEqual({ name: 'id', type: 'integer', nullable: false, default: null, identity: true });
  });

  describe('foreign keys', () => {
    it('defaults to NO ACTION', () => {
      expect(modelOf('posts').foreignKeys).toEqual([
        { columns: ['user_id'], refTable: 'users', refColumns: ['id'], onDelete: 'no action' },
      ]);
    });

    it('translates each onDelete setting', () => {
      expect(modelOf('members').foreignKeys).toEqual([
        { columns: ['team_id'], refTable: 'teams', refColumns: ['id'], onDelete: 'cascade' },
        { columns: ['former_team_id'], refTable: 'teams', refColumns: ['id'], onDelete: 'set null' },
      ]);
      const strict = defineTable({
        name: 'strict',
        fields: { teamId: { type: 'uuid', refersTo: 'teams.id', onDelete: 'restrict' } },
      });
      expect(modelOf('strict', [teams, strict]).foreignKeys[0].onDelete).toBe('restrict');
    });

    it('follows a column override on the referenced table', () => {
      const codes = defineTable({ name: 'codes', fields: { value: { type: 'text', primary: true, column: 'code_value' } } });
      const uses = defineTable({ name: 'uses', fields: { code: { type: 'text', refersTo: 'codes.value' } } });
      expect(modelOf('uses', [codes, uses]).foreignKeys[0].refColumns).toEqual(['code_value']);
    });
  });

  describe('defaults', () => {
    const column = (field: object) => {
      const table = defineTable({ name: 't', fields: { value: field as never } });
      return modelOf('t', [table]).columns[0];
    };

    it('writes literals the way PostgreSQL prints them', () => {
      expect(column({ type: 'text', default: 'draft' }).default).toBe(`'draft'`);
      expect(column({ type: 'text', default: "it's" }).default).toBe(`'it''s'`);
      expect(column({ type: 'integer', default: 5 }).default).toBe('5');
      expect(column({ type: 'boolean', default: false }).default).toBe('false');
    });

    it('leaves the ::jsonb cast off json defaults', () => {
      expect(column({ type: 'json', default: { a: 1 } }).default).toBe(`'{"a":1}'`);
    });

    it('uses the generated expression for auto fields', () => {
      expect(column({ type: 'timestamp', auto: true }).default).toBe('now()');
      expect(column({ type: 'date', auto: true }).default).toBe('CURRENT_DATE');
    });
  });
});
