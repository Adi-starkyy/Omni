import { describe, expect, it } from 'vitest';
import { buildWhere } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

describe('buildWhere', () => {
  const where = (w: Parameters<typeof buildWhere>[1]) => buildWhere(users, w);

  it('returns nothing for no condition', () => {
    expect(where(undefined)).toEqual({ sql: '', params: [] });
    expect(where({})).toEqual({ sql: '', params: [] });
    expect(where([])).toEqual({ sql: '', params: [] });
  });

  it('short form means "all equal"', () => {
    expect(where({ email: 'a@x.com', isActive: true })).toEqual({
      sql: '"email" = $1 AND "is_active" = $2',
      params: ['a@x.com', true],
    });
  });

  it.each([
    ['=', '"age" = $1'],
    ['!=', '"age" <> $1'],
    ['<', '"age" < $1'],
    ['<=', '"age" <= $1'],
    ['>', '"age" > $1'],
    ['>=', '"age" >= $1'],
  ] as const)('operator %s', (op, sql) => {
    expect(where([['age', op, 5]])).toEqual({ sql, params: [5] });
  });

  it('like and ilike', () => {
    expect(where([['name', 'like', 'A%']])).toEqual({ sql: '"name" LIKE $1', params: ['A%'] });
    expect(where([['name', 'ilike', 'a%']])).toEqual({ sql: '"name" ILIKE $1', params: ['a%'] });
  });

  it('in and not in use one array parameter', () => {
    expect(where([['age', 'in', [1, 2, 3]]])).toEqual({ sql: '"age" = ANY($1)', params: [[1, 2, 3]] });
    expect(where([['age', 'not in', [1, 2]]])).toEqual({ sql: '"age" <> ALL($1)', params: [[1, 2]] });
    expect(where([['age', 'in', []]])).toEqual({ sql: '"age" = ANY($1)', params: [[]] });
  });

  it('turns null into IS NULL / IS NOT NULL without a parameter', () => {
    expect(where({ age: null, name: 'x' })).toEqual({ sql: '"age" IS NULL AND "name" = $1', params: ['x'] });
    expect(where([['age', '!=', null]])).toEqual({ sql: '"age" IS NOT NULL', params: [] });
    expect(() => where([['age', '>', null]])).toThrow(ValidationError);
  });

  it('numbers placeholders in order, and continues after an offset', () => {
    expect(where([['age', '>=', 18], ['name', 'like', 'A%'], ['email', '=', 'e']])).toEqual({
      sql: '"age" >= $1 AND "name" LIKE $2 AND "email" = $3',
      params: [18, 'A%', 'e'],
    });
    expect(buildWhere(users, { name: 'x', age: 3 }, 4)).toEqual({ sql: '"name" = $5 AND "age" = $6', params: ['x', 3] });
  });

  it('groups OR conditions with parentheses, in both forms', () => {
    expect(where({ or: [{ name: 'A', isActive: true }, [['age', '>', 60]]] })).toEqual({
      sql: '("name" = $1 AND "is_active" = $2) OR ("age" > $3)',
      params: ['A', true, 60],
    });
  });

  it('rejects bad input', () => {
    expect(() => where({ nope: 1 })).toThrow(/no field called "nope"/);
    expect(() => where([['nope', '=', 1]])).toThrow(ValidationError);
    expect(() => where({ constructor: 1 })).toThrow(ValidationError); // inherited names are not fields
    expect(() => where([['age', '~~', 1] as never])).toThrow(/unknown operator/);
    expect(() => where({ age: undefined })).toThrow(/undefined/); // never silently drop a filter
    expect(() => where({ age: 1, or: [{ age: 2 }] })).toThrow(ValidationError);
    expect(() => where({ or: [] })).toThrow(ValidationError);
    expect(() => where({ or: [{}] })).toThrow(ValidationError);
    expect(() => where({ or: [{ or: [{ age: 1 }] }] })).toThrow(/only be used once/);
    expect(() => where([['age', 'in', 5]])).toThrow(ValidationError);
    expect(() => where([['name', 'like', 5]])).toThrow(ValidationError);
  });
});
