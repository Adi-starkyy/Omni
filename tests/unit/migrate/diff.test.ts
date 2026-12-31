import { describe, expect, it } from 'vitest';
import { buildChangeSql, constraintKey } from '../../../src/migrate/change-sql.js';
import { diff, type Change } from '../../../src/migrate/diff.js';
import type { ColumnModel, SchemaModel, TableModel } from '../../../src/migrate/model.js';
import { modelFromTables } from '../../../src/migrate/from-tables.js';
import { allTables } from '../../fixtures/tables.js';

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
const kinds = (want: SchemaModel, have: SchemaModel) => diff(want, have).map((c) => c.kind);

describe('diff', () => {
  it('finds nothing when both sides are the same', () => {
    const model = modelFromTables(Object.values(allTables));
    expect(diff(model, model)).toEqual([]);
  });

  it('creates a missing table, and adds its foreign keys afterwards', () => {
    const fk = { columns: ['user_id'], refTable: 'users', refColumns: ['id'], onDelete: 'cascade' as const };
    const want = schema(table('posts', [col('user_id', 'integer')], { foreignKeys: [fk] }), table('users', [col('id', 'integer')]));
    const changes = diff(want, schema());
    expect(changes.map((c) => c.kind)).toEqual(['createTable', 'createTable', 'addForeignKey']);
  });

  it('never drops a table that only the database has', () => {
    expect(diff(schema(), schema(table('old', [col('a')])))).toEqual([]);
  });

  it('adds and drops columns', () => {
    const changes = diff(schema(table('t', [col('a'), col('b')])), schema(table('t', [col('a'), col('c')])));
    expect(changes.map((c) => [c.kind, c.kind === 'dropColumn' || c.kind === 'addColumn' ? c.column.name : ''])).toEqual([
      ['dropColumn', 'c'],
      ['addColumn', 'b'],
    ]);
  });

  it('sees a changed type, nullability, default and identity', () => {
    const have = schema(table('t', [col('a', 'integer'), col('b'), col('c'), col('d', 'integer')]));
    const want = schema(
      table('t', [
        col('a', 'bigint'),
        col('b', 'text', { nullable: false }),
        col('c', 'text', { default: `'x'` }),
        col('d', 'integer', { identity: true, nullable: false }),
      ]),
    );
    expect(kinds(want, have)).toEqual(['changeType', 'setNullable', 'setDefault', 'setNullable', 'setIdentity']);
  });

  it('ignores the default of an identity column', () => {
    const have = schema(table('t', [col('id', 'integer', { identity: true, nullable: false })]));
    expect(diff(have, have)).toEqual([]);
  });

  it('can tell varchar(50) from varchar(255)', () => {
    const changes = diff(schema(table('t', [col('a', 'varchar(255)')])), schema(table('t', [col('a', 'varchar(50)')])));
    expect(changes).toMatchObject([{ kind: 'changeType', from: 'varchar(50)' }]);
  });

  it('compares keys: drops the old ones first, adds the new ones last', () => {
    const fk = { columns: ['a'], refTable: 'x', refColumns: ['id'], onDelete: 'no action' as const };
    const have = schema(table('t', [col('a'), col('b')], { primaryKey: ['a'], unique: [['b']] }));
    const want = schema(table('t', [col('a'), col('b')], { primaryKey: ['a', 'b'], unique: [['a', 'b']], foreignKeys: [fk] }));
    expect(kinds(want, have)).toEqual(['dropPrimaryKey', 'dropUnique', 'addPrimaryKey', 'addUnique', 'addForeignKey']);
  });

  it('replaces a foreign key whose onDelete changed', () => {
    const base = { columns: ['a'], refTable: 'x', refColumns: ['id'] };
    const have = schema(table('t', [col('a')], { foreignKeys: [{ ...base, onDelete: 'no action' }] }));
    const want = schema(table('t', [col('a')], { foreignKeys: [{ ...base, onDelete: 'cascade' }] }));
    expect(kinds(want, have)).toEqual(['dropForeignKey', 'addForeignKey']);
  });

  it('puts the order right: drops, then columns, then new rules', () => {
    const have = schema(table('t', [col('old')], { unique: [['old']] }));
    const want = schema(table('t', [col('new')], { unique: [['new']] }));
    expect(kinds(want, have)).toEqual(['dropUnique', 'dropColumn', 'addColumn', 'addUnique']);
  });

  it('reports changed enum values instead of skipping them', () => {
    const enumColumn = (values: string[]) => col('s', 'e', { enumValues: values });
    const changes = diff(schema(table('t', [enumColumn(['a', 'b'])])), schema(table('t', [enumColumn(['a'])])));
    expect(changes).toMatchObject([{ kind: 'unsupported', column: 's' }]);
    expect(() => buildChangeSql(changes)).toThrow(/cannot be changed yet/);
  });
});

describe('buildChangeSql', () => {
  it('writes a new table', () => {
    const t = table('items', [col('id', 'integer', { identity: true, nullable: false }), col('label', 'varchar(20)', { default: `'x'` })], {
      primaryKey: ['id'],
      unique: [['label']],
    });
    expect(buildChangeSql([{ kind: 'createTable', table: t }])).toEqual([
      [
        'CREATE TABLE "items" (',
        '  "id" integer GENERATED BY DEFAULT AS IDENTITY NOT NULL,',
        `  "label" varchar(20) DEFAULT ('x'),`,
        '  CONSTRAINT "items_pkey" PRIMARY KEY ("id"),',
        '  CONSTRAINT "items_label_key" UNIQUE ("label")',
        ')',
      ].join('\n'),
    ]);
  });

  it('writes column changes', () => {
    const sql = buildChangeSql([
      { kind: 'addColumn', table: 't', column: col('n', 'integer', { nullable: false, default: '0' }) },
      { kind: 'dropColumn', table: 't', column: col('gone') },
      { kind: 'changeType', table: 't', column: col('a', 'bigint'), from: 'integer' },
      { kind: 'setNullable', table: 't', column: 'a', nullable: false },
      { kind: 'setNullable', table: 't', column: 'a', nullable: true },
      { kind: 'setDefault', table: 't', column: 'a', default: '1' },
      { kind: 'setDefault', table: 't', column: 'a', default: null },
      { kind: 'setIdentity', table: 't', column: 'a', identity: true },
      { kind: 'setIdentity', table: 't', column: 'a', identity: false },
    ]);
    expect(sql).toEqual([
      'ALTER TABLE "t" ADD COLUMN "n" integer DEFAULT (0) NOT NULL',
      'ALTER TABLE "t" DROP COLUMN "gone"',
      'ALTER TABLE "t" ALTER COLUMN "a" TYPE bigint USING "a"::bigint',
      'ALTER TABLE "t" ALTER COLUMN "a" SET NOT NULL',
      'ALTER TABLE "t" ALTER COLUMN "a" DROP NOT NULL',
      'ALTER TABLE "t" ALTER COLUMN "a" SET DEFAULT (1)',
      'ALTER TABLE "t" ALTER COLUMN "a" DROP DEFAULT',
      'ALTER TABLE "t" ALTER COLUMN "a" ADD GENERATED BY DEFAULT AS IDENTITY',
      'ALTER TABLE "t" ALTER COLUMN "a" DROP IDENTITY',
    ]);
  });

  it('never forces values into a shorter text type, which would cut them', () => {
    const sql = buildChangeSql([
      { kind: 'changeType', table: 't', column: col('a', 'varchar(3)'), from: 'varchar(20)' },
      { kind: 'changeType', table: 't', column: col('b', 'char(2)'), from: 'text' },
      { kind: 'changeType', table: 't', column: col('c', 'varchar(3)[]'), from: 'text[]' },
    ]);
    expect(sql).toEqual([
      'ALTER TABLE "t" ALTER COLUMN "a" TYPE varchar(3) USING "a"::text',
      'ALTER TABLE "t" ALTER COLUMN "b" TYPE char(2) USING "b"::text',
      'ALTER TABLE "t" ALTER COLUMN "c" TYPE varchar(3)[] USING "c"::text[]',
    ]);
  });

  it.each([
    ['numeric(10,4)', 'numeric(10,0)', true],
    ['numeric', 'numeric(10,2)', true],
    ['double precision', 'numeric(10,2)', true],
    ['text', 'numeric(10,2)', true],
    ['numeric(10,2)', 'integer', true],
    ['real', 'bigint', true],
    ['numeric(10,2)[]', 'numeric(10,0)[]', true],
    ['numeric(10,2)', 'numeric(12,2)', false],
    ['numeric(10,2)', 'numeric(12,4)', false],
    ['integer', 'numeric(10,2)', false],
    ['numeric(10,0)', 'bigint', false],
    ['numeric(10,4)', 'numeric', false],
    ['integer', 'bigint', false],
  ])('checks the data before a change from %s to %s only if it could round', (from, to, checked) => {
    const [sql] = buildChangeSql([{ kind: 'changeType', table: 't', column: col('a', to), from }]);
    expect(sql.includes('would round existing values')).toBe(checked);
    expect(sql).toContain('ALTER TABLE "t" ALTER COLUMN "a" TYPE');
  });

  it('creates an enum type once, before it is used', () => {
    const e = col('status', 't_status', { enumValues: ['a', "it's"] });
    const sql = buildChangeSql([
      { kind: 'addColumn', table: 't', column: e },
      { kind: 'changeType', table: 't', column: e, from: 'text' },
    ]);
    expect(sql).toEqual([
      `CREATE TYPE "t_status" AS ENUM ('a', 'it''s')`,
      'ALTER TABLE "t" ADD COLUMN "status" "t_status"',
      'ALTER TABLE "t" ALTER COLUMN "status" TYPE "t_status" USING "status"::text::"t_status"',
    ]);
  });

  it('writes key changes, using the real names when it has them', () => {
    const fk = { columns: ['a'], refTable: 'x', refColumns: ['id'], onDelete: 'set null' as const };
    const names = new Map([
      [constraintKey.primaryKey('t'), 'custom_pk'],
      [constraintKey.unique('t', ['a', 'b']), 'custom_uq'],
      [constraintKey.foreignKey('t', fk), 'custom_fk'],
    ]);
    const changes: Change[] = [
      { kind: 'dropPrimaryKey', table: 't', columns: ['a'] },
      { kind: 'dropUnique', table: 't', columns: ['a', 'b'] },
      { kind: 'dropForeignKey', table: 't', foreignKey: fk },
      { kind: 'addPrimaryKey', table: 't', columns: ['a', 'b'] },
      { kind: 'addUnique', table: 't', columns: ['b'] },
      { kind: 'addForeignKey', table: 't', foreignKey: fk },
    ];
    expect(buildChangeSql(changes, names)).toEqual([
      'ALTER TABLE "t" DROP CONSTRAINT "custom_pk"',
      'ALTER TABLE "t" DROP CONSTRAINT "custom_uq"',
      'ALTER TABLE "t" DROP CONSTRAINT "custom_fk"',
      'ALTER TABLE "t" ADD CONSTRAINT "t_pkey" PRIMARY KEY ("a", "b")',
      'ALTER TABLE "t" ADD CONSTRAINT "t_b_key" UNIQUE ("b")',
      'ALTER TABLE "t" ADD CONSTRAINT "t_a_fkey" FOREIGN KEY ("a") REFERENCES "x" ("id") ON DELETE SET NULL',
    ]);
    // Without names it falls back to PostgreSQL's own naming.
    expect(buildChangeSql([changes[0]])).toEqual(['ALTER TABLE "t" DROP CONSTRAINT "t_pkey"']);
  });

  it('refuses a name that could break out of the SQL', () => {
    expect(() => buildChangeSql([{ kind: 'dropColumn', table: 'a"; DROP TABLE x; --', column: col('b') }])).toThrow(/not a safe table or column name/);
  });

  it('refuses a type that is not a plain type name', () => {
    expect(() => buildChangeSql([{ kind: 'addColumn', table: 't', column: col('a', 'integer); DROP TABLE t; --') }])).toThrow(/cannot be written safely/);
  });
});
