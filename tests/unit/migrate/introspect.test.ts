import { describe, expect, it } from 'vitest';
import { introspect, type QueryFn } from '../../../src/migrate/introspect.js';

type Row = Record<string, unknown>;

// Pretends to be the database: answers the columns query and the constraints query with fixed rows.
function fakeDatabase(columns: Row[], constraints: Row[]) {
  const calls: { sql: string; params: unknown[] | undefined }[] = [];
  const query: QueryFn = async (sql, params) => {
    calls.push({ sql, params });
    return { rows: sql.includes('FROM pg_attribute') ? columns : constraints };
  };
  return { query, calls };
}

const column = (table: string, name: string, extra: Row = {}): Row => ({
  table_name: table,
  column_name: name,
  type: 'text',
  not_null: false,
  identity: false,
  default_expr: null,
  ...extra,
});

describe('introspect', () => {
  it('returns no tables for an empty database', async () => {
    const { query } = fakeDatabase([], []);
    expect(await introspect(query)).toEqual({ tables: [] });
  });

  it('asks about the given schema, as a bound parameter', async () => {
    const { query, calls } = fakeDatabase([], []);
    await introspect(query, 'reporting');
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.params).toEqual(['reporting']);
    expect(calls[0].sql).not.toContain('reporting');
  });

  it('defaults to the public schema', async () => {
    const { query, calls } = fakeDatabase([], []);
    await introspect(query);
    expect(calls[0].params).toEqual(['public']);
  });

  it('groups columns by table and keeps their order', async () => {
    const { query } = fakeDatabase(
      [column('a', 'one'), column('a', 'two'), column('b', 'only')],
      [],
    );
    const { tables } = await introspect(query);
    expect(tables.map((t) => [t.name, t.columns.map((c) => c.name)])).toEqual([
      ['a', ['one', 'two']],
      ['b', ['only']],
    ]);
  });

  it('maps column details', async () => {
    const { query } = fakeDatabase(
      [
        column('t', 'id', { type: 'uuid', not_null: true, default_expr: 'gen_random_uuid()' }),
        column('t', 'created', { type: 'timestamp with time zone', not_null: true, default_expr: 'now()' }),
        column('t', 'seen', { type: 'timestamp without time zone' }),
        column('t', 'role', { not_null: true, default_expr: `'member'::text` }),
        column('t', 'n', { type: 'integer', not_null: true, identity: true }),
      ],
      [],
    );
    const [table] = (await introspect(query)).tables;
    expect(table.columns).toEqual([
      { name: 'id', type: 'uuid', nullable: false, default: 'gen_random_uuid()', identity: false },
      { name: 'created', type: 'timestamptz', nullable: false, default: 'now()', identity: false },
      { name: 'seen', type: 'timestamp', nullable: true, default: null, identity: false },
      { name: 'role', type: 'text', nullable: false, default: `'member'`, identity: false },
      { name: 'n', type: 'integer', nullable: false, default: null, identity: true },
    ]);
  });

  it('maps primary, unique and foreign keys', async () => {
    const { query } = fakeDatabase(
      [column('posts', 'id'), column('posts', 'user_id'), column('posts', 'slug'), column('users', 'id')],
      [
        { table_name: 'posts', kind: 'p', columns: ['id'], ref_table: null, ref_columns: null, on_delete: ' ' },
        { table_name: 'posts', kind: 'u', columns: ['user_id', 'slug'], ref_table: null, ref_columns: null, on_delete: ' ' },
        { table_name: 'posts', kind: 'f', columns: ['user_id'], ref_table: 'users', ref_columns: ['id'], on_delete: 'c' },
        { table_name: 'users', kind: 'p', columns: ['id'], ref_table: null, ref_columns: null, on_delete: ' ' },
      ],
    );
    const { tables } = await introspect(query);
    const posts = tables.find((t) => t.name === 'posts')!;
    expect(posts.primaryKey).toEqual(['id']);
    expect(posts.unique).toEqual([['user_id', 'slug']]);
    expect(posts.foreignKeys).toEqual([{ columns: ['user_id'], refTable: 'users', refColumns: ['id'], onDelete: 'cascade' }]);
    expect(tables.find((t) => t.name === 'users')!.foreignKeys).toEqual([]);
  });

  it.each([
    ['a', 'no action'],
    ['r', 'restrict'],
    ['c', 'cascade'],
    ['n', 'set null'],
    ['d', 'set default'],
  ])('reads the delete action %s as %s', async (code, action) => {
    const { query } = fakeDatabase(
      [column('t', 'x')],
      [{ table_name: 't', kind: 'f', columns: ['x'], ref_table: 'o', ref_columns: ['id'], on_delete: code }],
    );
    expect((await introspect(query)).tables[0].foreignKeys[0].onDelete).toBe(action);
  });

  it('ignores constraints on tables it has no columns for', async () => {
    const { query } = fakeDatabase([], [{ table_name: 'ghost', kind: 'p', columns: ['id'], ref_table: null, ref_columns: null, on_delete: ' ' }]);
    expect(await introspect(query)).toEqual({ tables: [] });
  });
});
