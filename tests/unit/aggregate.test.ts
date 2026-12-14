import { describe, expect, it } from 'vitest';
import { buildAggregate } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { orders, users } from '../fixtures/tables.js';

describe('buildAggregate', () => {
  it('counts every row', () => {
    expect(buildAggregate(orders, { compute: { n: ['count'] } })).toEqual({ sql: 'SELECT COUNT(*) AS "n" FROM "orders"', params: [] });
  });

  it('groups and calculates per group', () => {
    const { sql } = buildAggregate(orders, {
      groupBy: ['status'],
      compute: { orders: ['count'], revenue: ['sum', 'total'], biggest: ['max', 'total'], typical: ['avg', 'qty'], first: ['min', 'placedOn'] },
    });
    expect(sql).toBe(
      'SELECT "status", COUNT(*) AS "orders", SUM("total") AS "revenue", MAX("total") AS "biggest", ' +
        'AVG("qty") AS "typical", MIN("placed_on") AS "first" FROM "orders" GROUP BY "status"',
    );
  });

  it('uses the database column in GROUP BY and the field name in the result', () => {
    expect(buildAggregate(orders, { groupBy: ['placedOn'], compute: { n: ['count'] } }).sql).toBe(
      'SELECT "placed_on" AS "placedOn", COUNT(*) AS "n" FROM "orders" GROUP BY "placed_on"',
    );
  });

  it('counts a field (skipping nulls) when one is given', () => {
    expect(buildAggregate(orders, { compute: { dated: ['count', 'placedOn'] } }).sql).toBe('SELECT COUNT("placed_on") AS "dated" FROM "orders"');
  });

  it('numbers where, take and skip parameters in order', () => {
    const { sql, params } = buildAggregate(orders, {
      where: [['qty', '>=', 2]],
      groupBy: ['status'],
      compute: { revenue: ['sum', 'total'] },
      sort: ['revenue', 'desc'],
      take: 5,
      skip: 10,
    });
    expect(sql).toBe(
      'SELECT "status", SUM("total") AS "revenue" FROM "orders" WHERE "qty" >= $1 GROUP BY "status" ORDER BY "revenue" DESC LIMIT $2 OFFSET $3',
    );
    expect(params).toEqual([2, 5, 10]);
  });

  it('can sort by a group field or a result name, and nothing else', () => {
    const base = { groupBy: ['placedOn'] as string[], compute: { n: ['count'] as [string] } };
    expect(buildAggregate(orders, { ...base, sort: [['placedOn', 'asc'], ['n', 'desc']] }).sql).toContain('ORDER BY "placed_on" ASC, "n" DESC');
    expect(() => buildAggregate(orders, { ...base, sort: ['status', 'asc'] })).toThrow(/cannot sort by "status"/);
  });

  describe('rejects', () => {
    const build = (options: unknown) => () => buildAggregate(orders, options as never);

    it.each([
      ['no options', undefined],
      ['no compute', {}],
      ['an empty compute', { compute: {} }],
      ['compute as a list', { compute: [['count']] }],
      ['a calculation that is not a list', { compute: { n: 'count' } }],
      ['an unknown function', { compute: { n: ['median', 'total'] } }],
      ['a calculation with three parts', { compute: { n: ['sum', 'total', 'qty'] } }],
      ['sum without a field', { compute: { n: ['sum'] } }],
      ['an unknown field', { compute: { n: ['sum', 'nope'] } }],
      ['sum on text', { compute: { n: ['sum', 'status'] } }],
      ['avg on a date', { compute: { n: ['avg', 'placedOn'] } }],
      ['max on a boolean', { compute: { n: ['max', 'isActive'] } }],
      ['an unsafe result name', { compute: { 'a"b': ['count'] } }],
      ['an empty groupBy', { groupBy: [], compute: { n: ['count'] } }],
      ['a groupBy field that does not exist', { groupBy: ['nope'], compute: { n: ['count'] } }],
      ['a result name that repeats a group field', { groupBy: ['status'], compute: { status: ['count'] } }],
      ['a negative take', { compute: { n: ['count'] }, take: -1 }],
    ])('%s', (_label, options) => {
      expect(build(options)).toThrow(ValidationError);
    });

    it('max on a boolean names the problem', () => {
      expect(() => buildAggregate(users, { compute: { n: ['max', 'isActive'] } })).toThrow(/does not work on "isActive"/);
    });
  });
});
