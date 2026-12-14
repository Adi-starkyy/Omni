import { describe, expect, it } from 'vitest';
import { normalizeDefault, normalizeType, parseType } from '../../../src/migrate/defaults.js';
import { introspect, type QueryFn } from '../../../src/migrate/introspect.js';
import { modelFromTables } from '../../../src/migrate/from-tables.js';
import { gadgets } from '../../fixtures/tables.js';

describe('normalizeType', () => {
  it.each([
    ['character varying(255)', 'varchar(255)'],
    ['character varying', 'varchar'],
    ['character(2)', 'char(2)'],
    ['character varying(10)[]', 'varchar(10)[]'],
    ['timestamp with time zone', 'timestamptz'],
    ['timestamp without time zone', 'timestamp'],
    ['time without time zone', 'time'],
    ['numeric(10,2)', 'numeric(10,2)'],
    ['double precision', 'double precision'],
    ['text[]', 'text[]'],
    ['integer', 'integer'],
    ['gadgets_status', 'gadgets_status'],
  ])('%s becomes %s', (type, expected) => {
    expect(normalizeType(type)).toBe(expected);
  });
});

describe('parseType', () => {
  it.each([
    ['text', { name: 'text', args: [], array: false }],
    ['varchar(255)', { name: 'varchar', args: [255], array: false }],
    ['numeric(10,2)', { name: 'numeric', args: [10, 2], array: false }],
    ['numeric(10, 2)', { name: 'numeric', args: [10, 2], array: false }],
    ['double precision', { name: 'double precision', args: [], array: false }],
    ['text[]', { name: 'text', args: [], array: true }],
    ['varchar(10)[]', { name: 'varchar', args: [10], array: true }],
    ['gadgets_status', { name: 'gadgets_status', args: [], array: false }],
  ])('%s', (type, expected) => {
    expect(parseType(type)).toEqual(expected);
  });

  it('tells varchar(50) from varchar(255)', () => {
    expect(parseType('varchar(50)').args).not.toEqual(parseType('varchar(255)').args);
  });
});

describe('normalizeDefault for the newer types', () => {
  it.each([
    ['text[]', `'{a,b}'::text[]`, `'{a,b}'`],
    ['integer[]', `'{1,2}'::integer[]`, `'{1,2}'`],
    ['varchar(10)[]', `'{a}'::character varying[]`, `'{a}'`],
    ['gadgets_status', `'draft'::gadgets_status`, `'draft'`],
    ['smallint', '0', '0'],
    ['smallint', `'-1'::smallint`, '-1'],
    ['real', `'1.5'::real`, '1.5'],
    ['double precision', `'0.25'::double precision`, '0.25'],
    ['time', `'09:00:00'::time without time zone`, `'09:00:00'`],
    ['interval', `'1 day'::interval`, `'1 day'`],
    ['inet', `'127.0.0.1'::inet`, `'127.0.0.1'`],
    ['timestamp', `'2020-01-01 00:00:00'::timestamp without time zone`, `'2020-01-01 00:00:00'`],
  ])('%s: %s', (type, expression, expected) => {
    expect(normalizeDefault(type, expression)).toBe(expected);
  });
});

describe('modelFromTables for the newer types', () => {
  const columns = modelFromTables([gadgets]).tables[0].columns;
  const column = (name: string) => columns.find((c) => c.name === name)!;

  it('spells every type the way the database reports it', () => {
    expect(columns.map((c) => [c.name, c.type])).toEqual([
      ['id', 'integer'],
      ['code', 'varchar(8)'],
      ['country', 'char(2)'],
      ['price', 'numeric(10,2)'],
      ['stock', 'smallint'],
      ['weight', 'real'],
      ['ratio', 'double precision'],
      ['opens_at', 'time'],
      ['seen_at', 'timestamp'],
      ['warranty', 'interval'],
      ['photo', 'bytea'],
      ['ip', 'inet'],
      ['tags', 'text[]'],
      ['scores', 'integer[]'],
      ['status', 'gadgets_status'],
    ]);
  });

  it('keeps the enum values on the enum column only', () => {
    expect(column('status').enumValues).toEqual(['draft', 'live', 'retired']);
    expect(column('code')).not.toHaveProperty('enumValues');
  });

  it('writes defaults without casts', () => {
    expect(column('stock').default).toBe('0');
    expect(column('status').default).toBe(`'draft'`);
  });
});

describe('introspect with the newer types (canned catalog rows)', () => {
  const row = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
    table_name: 't',
    column_name: name,
    type,
    not_null: false,
    identity: false,
    default_expr: null,
    ...extra,
  });
  const query: QueryFn = async (sql) => ({
    rows: sql.includes('FROM pg_attribute')
      ? [
          row('a', 'character varying(8)'),
          row('b', 'character(2)'),
          row('c', 'time without time zone'),
          row('d', 'timestamp without time zone'),
          row('e', 'character varying(10)[]'),
          row('f', 'text[]', { default_expr: `'{x,y}'::text[]` }),
          row('g', 'gadgets_status', { default_expr: `'draft'::gadgets_status`, enum_values: ['draft', 'live'] }),
          row('h', 'smallint', { default_expr: `'-1'::smallint` }),
        ]
      : [],
  });

  it('spells types like the model and reads enum values', async () => {
    const [table] = (await introspect(query)).tables;
    expect(table.columns).toEqual([
      { name: 'a', type: 'varchar(8)', nullable: true, default: null, identity: false },
      { name: 'b', type: 'char(2)', nullable: true, default: null, identity: false },
      { name: 'c', type: 'time', nullable: true, default: null, identity: false },
      { name: 'd', type: 'timestamp', nullable: true, default: null, identity: false },
      { name: 'e', type: 'varchar(10)[]', nullable: true, default: null, identity: false },
      { name: 'f', type: 'text[]', nullable: true, default: `'{x,y}'`, identity: false },
      { name: 'g', type: 'gadgets_status', nullable: true, default: `'draft'`, identity: false, enumValues: ['draft', 'live'] },
      { name: 'h', type: 'smallint', nullable: true, default: '-1', identity: false },
    ]);
  });
});
