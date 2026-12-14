import { describe, expect, it } from 'vitest';
import { defineTable, ValidationError } from '../../../src/index.js';
import { buildChangeSql, constraintKey } from '../../../src/migrate/change-sql.js';
import { diff } from '../../../src/migrate/diff.js';
import { modelFromTables } from '../../../src/migrate/from-tables.js';
import type { ColumnModel, SchemaModel, TableModel } from '../../../src/migrate/model.js';

const col = (name: string, type = 'text', extra: Partial<ColumnModel> = {}): ColumnModel => ({
  name,
  type,
  nullable: true,
  default: null,
  identity: false,
  ...extra,
});
const table = (name: string, columns: ColumnModel[], extra: Partial<TableModel> = {}): TableModel => ({
  name,
  columns,
  primaryKey: [],
  unique: [],
  foreignKeys: [],
  ...extra,
});
const schema = (...tables: TableModel[]): SchemaModel => ({ tables });

describe('renamedFrom in defineTable', () => {
  it('is accepted on a field and on a table', () => {
    expect(() => defineTable({ name: 'people', renamedFrom: 'users', fields: { fullName: { type: 'text', renamedFrom: 'name' } } })).not.toThrow();
  });

  it.each([
    ['a table renamed from itself', { name: 'a', renamedFrom: 'a', fields: { x: { type: 'text' } } }],
    ['a table with an unsafe old name', { name: 'a', renamedFrom: 'a"; --', fields: { x: { type: 'text' } } }],
    ['a field renamed from its own column', { name: 'a', fields: { fullName: { type: 'text', renamedFrom: 'full_name' } } }],
    ['a field with an unsafe old name', { name: 'a', fields: { x: { type: 'text', renamedFrom: 'x"; --' } } }],
  ])('rejects %s', (_label, definition) => {
    expect(() => defineTable(definition as never)).toThrow(ValidationError);
  });

  it('is carried into the model only when it is set', () => {
    const t = defineTable({ name: 'people', renamedFrom: 'users', fields: { fullName: { type: 'text', renamedFrom: 'name' }, age: { type: 'integer' } } });
    const [model] = modelFromTables([t]).tables;
    expect(model.renamedFrom).toBe('users');
    expect(model.columns.find((c) => c.name === 'full_name')?.renamedFrom).toBe('name');
    expect(model.columns.find((c) => c.name === 'age')).not.toHaveProperty('renamedFrom');
  });
});

describe('diff: renaming a column', () => {
  it('renames instead of dropping and adding', () => {
    const have = schema(table('t', [col('name')]));
    const want = schema(table('t', [col('full_name', 'text', { renamedFrom: 'name' })]));
    expect(diff(want, have)).toEqual([{ kind: 'renameColumn', table: 't', from: 'name', to: 'full_name' }]);
  });

  it('renames and changes the type in the same plan', () => {
    const have = schema(table('t', [col('n', 'integer')]));
    const want = schema(table('t', [col('amount', 'bigint', { renamedFrom: 'n' })]));
    expect(diff(want, have).map((c) => c.kind)).toEqual(['renameColumn', 'changeType']);
  });

  it('does nothing once the rename has already happened', () => {
    const done = schema(table('t', [col('full_name', 'text', { renamedFrom: 'name' })]));
    expect(diff(done, schema(table('t', [col('full_name')])))).toEqual([]);
  });

  it('treats it as a new column when the old one does not exist', () => {
    const want = schema(table('t', [col('b', 'text', { renamedFrom: 'a' })]));
    expect(diff(want, schema(table('t', [col('c')]))).map((c) => c.kind)).toEqual(['dropColumn', 'addColumn']);
  });

  it('refuses when the old column is still wanted', () => {
    const have = schema(table('t', [col('a')]));
    const want = schema(table('t', [col('a'), col('b', 'text', { renamedFrom: 'a' })]));
    expect(diff(want, have)[0]).toMatchObject({ kind: 'unsupported', column: 'b' });
  });

  it('refuses two columns renamed from the same old one', () => {
    const have = schema(table('t', [col('a')]));
    const want = schema(table('t', [col('b', 'text', { renamedFrom: 'a' }), col('c', 'text', { renamedFrom: 'a' })]));
    expect(diff(want, have)[0]).toMatchObject({ kind: 'unsupported', column: 'c' });
  });

  it('keeps a unique rule on a renamed column instead of rebuilding it', () => {
    const have = schema(table('t', [col('a')], { unique: [['a']] }));
    const want = schema(table('t', [col('b', 'text', { renamedFrom: 'a' })], { unique: [['b']] }));
    expect(diff(want, have).map((c) => c.kind)).toEqual(['renameColumn']);
  });
});

describe('diff: renaming a table', () => {
  it('renames instead of dropping and creating', () => {
    const have = schema(table('users', [col('id', 'integer')]));
    const want = schema(table('people', [col('id', 'integer')], { renamedFrom: 'users' }));
    expect(diff(want, have)).toEqual([{ kind: 'renameTable', from: 'users', to: 'people' }]);
  });

  it('renames the table and a column in it', () => {
    const have = schema(table('users', [col('name')]));
    const want = schema(table('people', [col('full_name', 'text', { renamedFrom: 'name' })], { renamedFrom: 'users' }));
    expect(diff(want, have)).toEqual([
      { kind: 'renameTable', from: 'users', to: 'people' },
      { kind: 'renameColumn', table: 'people', from: 'name', to: 'full_name' },
    ]);
  });

  it('keeps foreign keys that point at the renamed table', () => {
    const fk = (refTable: string) => ({ columns: ['user_id'], refTable, refColumns: ['id'], onDelete: 'cascade' as const });
    const have = schema(table('users', [col('id', 'integer')]), table('posts', [col('user_id', 'integer')], { foreignKeys: [fk('users')] }));
    const want = schema(
      table('people', [col('id', 'integer')], { renamedFrom: 'users' }),
      table('posts', [col('user_id', 'integer')], { foreignKeys: [fk('people')] }),
    );
    expect(diff(want, have)).toEqual([{ kind: 'renameTable', from: 'users', to: 'people' }]);
  });

  it('keeps a foreign key that points at a renamed column', () => {
    const fk = (refColumn: string) => ({ columns: ['user_id'], refTable: 'users', refColumns: [refColumn], onDelete: 'cascade' as const });
    const have = schema(table('users', [col('uid', 'integer')]), table('posts', [col('user_id', 'integer')], { foreignKeys: [fk('uid')] }));
    const want = schema(
      table('users', [col('id', 'integer', { renamedFrom: 'uid' })]),
      table('posts', [col('user_id', 'integer')], { foreignKeys: [fk('id')] }),
    );
    expect(diff(want, have)).toEqual([{ kind: 'renameColumn', table: 'users', from: 'uid', to: 'id' }]);
  });

  it('does nothing once the rename has already happened, or when the old table is gone', () => {
    const want = schema(table('people', [col('id')], { renamedFrom: 'users' }));
    expect(diff(want, schema(table('people', [col('id')])))).toEqual([]);
    expect(diff(want, schema()).map((c) => c.kind)).toEqual(['createTable']);
  });

  it('refuses when the old table is still in the code', () => {
    const have = schema(table('users', [col('id')]));
    const want = schema(table('users', [col('id')]), table('people', [col('id')], { renamedFrom: 'users' }));
    expect(diff(want, have)[0]).toMatchObject({ kind: 'unsupported', table: 'people' });
  });
});

describe('SQL for renames', () => {
  it('writes the renames, tables first', () => {
    const have = schema(table('users', [col('name')]));
    const want = schema(table('people', [col('full_name', 'text', { renamedFrom: 'name' })], { renamedFrom: 'users' }));
    expect(buildChangeSql(diff(want, have))).toEqual([
      'ALTER TABLE "users" RENAME TO "people"',
      'ALTER TABLE "people" RENAME COLUMN "name" TO "full_name"',
    ]);
  });

  it('finds the real constraint name by the old table and column names', () => {
    // users.name was unique under the name users_name_key; both were renamed and the rule is dropped.
    const have = schema(table('users', [col('name')], { unique: [['name']] }));
    const want = schema(table('people', [col('full_name', 'text', { renamedFrom: 'name' })], { renamedFrom: 'users' }));
    const names = new Map([[constraintKey.unique('users', ['name']), 'users_name_key']]);
    expect(buildChangeSql(diff(want, have), names)).toEqual([
      'ALTER TABLE "users" RENAME TO "people"',
      'ALTER TABLE "people" RENAME COLUMN "name" TO "full_name"',
      'ALTER TABLE "people" DROP CONSTRAINT "users_name_key"',
    ]);
  });

  it('refuses to build SQL when a rename is unsafe', () => {
    const have = schema(table('t', [col('a')]));
    const want = schema(table('t', [col('a'), col('b', 'text', { renamedFrom: 'a' })]));
    expect(() => buildChangeSql(diff(want, have))).toThrow(/cannot be changed yet/);
  });
});
