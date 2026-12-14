import { describe, expect, it } from 'vitest';
import { buildWhere } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { gadgets } from '../fixtures/tables.js';

const where = (condition: Parameters<typeof buildWhere>[1]) => buildWhere(gadgets, condition);

describe('where on list fields', () => {
  it('contains means "has all of these"', () => {
    expect(where([['tags', 'contains', ['a', 'b']]])).toEqual({ sql: '"tags" @> $1', params: [['a', 'b']] });
  });

  it('overlaps means "has at least one of these"', () => {
    expect(where([['scores', 'overlaps', [1, 2]]])).toEqual({ sql: '"scores" && $1', params: [[1, 2]] });
  });

  it('can compare the whole list, or check for null', () => {
    expect(where([['tags', '=', ['a']]])).toEqual({ sql: '"tags" = $1', params: [['a']] });
    expect(where([['tags', '!=', ['a']]])).toEqual({ sql: '"tags" <> $1', params: [['a']] });
    expect(where({ tags: null })).toEqual({ sql: '"tags" IS NULL', params: [] });
    expect(where([['tags', '!=', null]])).toEqual({ sql: '"tags" IS NOT NULL', params: [] });
  });

  it('keeps the numbering going next to other conditions', () => {
    expect(where([['code', '=', 'x'], ['tags', 'contains', ['a']]]).sql).toBe('"code" = $1 AND "tags" @> $2');
  });

  it.each([['<'], ['>='], ['like'], ['ilike'], ['in'], ['not in'], ['between']] as const)('refuses %s on a list field', (operator) => {
    expect(() => where([['tags', operator, ['a']]])).toThrow(/list field/);
  });

  it('refuses contains and overlaps on a field that is not a list', () => {
    expect(() => where([['code', 'contains', ['a']]])).toThrow(/only works on list fields/);
    expect(() => where([['stock', 'overlaps', [1]]])).toThrow(/only works on list fields/);
  });

  it('needs a list of values for contains and overlaps', () => {
    expect(() => where([['tags', 'contains', 'a']])).toThrow(ValidationError);
    expect(() => where([['tags', 'overlaps', null]])).toThrow(ValidationError);
  });

  it('never puts the values into the SQL text', () => {
    const { sql, params } = where([['tags', 'contains', ["x'; DROP TABLE gadgets; --"]]]);
    expect(sql).toBe('"tags" @> $1');
    expect(JSON.stringify(params)).toContain('DROP TABLE');
  });
});

describe('where on the other new types', () => {
  it('works on enum, time, bytea and the number types like on any field', () => {
    expect(where([['status', 'in', ['draft', 'live']]])).toEqual({ sql: '"status" = ANY($1)', params: [['draft', 'live']] });
    expect(where([['stock', 'between', [1, 5]]]).sql).toBe('"stock" BETWEEN $1 AND $2');
    expect(where([['opensAt', '>=', '09:00:00']]).sql).toBe('"opens_at" >= $1');
    expect(where({ photo: null }).sql).toBe('"photo" IS NULL');
  });
});
