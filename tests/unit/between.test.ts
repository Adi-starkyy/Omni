import { describe, expect, it } from 'vitest';
import { buildList, buildWhere } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

describe('between', () => {
  it('uses two parameters, low then high', () => {
    expect(buildWhere(users, [['age', 'between', [18, 65]]])).toEqual({
      sql: '"age" BETWEEN $1 AND $2',
      params: [18, 65],
    });
  });

  it('keeps the numbering going when mixed with other conditions', () => {
    expect(buildWhere(users, [['name', '=', 'Asha'], ['age', 'between', [1, 2]]])).toEqual({
      sql: '"name" = $1 AND "age" BETWEEN $2 AND $3',
      params: ['Asha', 1, 2],
    });
    expect(buildWhere(users, [['age', 'between', [1, 2]]], 5).sql).toBe('"age" BETWEEN $6 AND $7');
  });

  it('works inside or-groups and list()', () => {
    expect(buildWhere(users, { or: [[['age', 'between', [1, 5]]], { name: 'Bo' }] }).sql).toBe('("age" BETWEEN $1 AND $2) OR ("name" = $3)');
    expect(buildList(users, { where: [['age', 'between', [18, 30]]], take: 5 }).params).toEqual([18, 30, 5]);
  });

  it.each([
    ['not a list', 5],
    ['one value', [1]],
    ['three values', [1, 2, 3]],
    ['a null end', [1, null]],
    ['an undefined end', [undefined, 2]],
  ])('rejects %s', (_label, value) => {
    expect(() => buildWhere(users, [['age', 'between', value]])).toThrow(ValidationError);
  });

  it('never puts the values into the SQL text', () => {
    const { sql, params } = buildWhere(users, [['name', 'between', ["a'; DROP TABLE users; --", 'z']]]);
    expect(sql).toBe('"name" BETWEEN $1 AND $2');
    expect(params[0]).toContain('DROP TABLE');
  });
});
