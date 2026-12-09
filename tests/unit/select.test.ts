import { describe, expect, it } from 'vitest';
import { buildCount, buildList } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { notes, users } from '../fixtures/tables.js';

describe('buildList', () => {
  it('selects with field-name aliases', () => {
    expect(buildList(users)).toEqual({
      sql: 'SELECT "id", "email", "name", "age", "is_active" AS "isActive", "created_at" AS "createdAt" FROM "users"',
      params: [],
    });
  });

  it('puts where, sort, take and skip together with ordered placeholders', () => {
    const { sql, params } = buildList(users, {
      where: [['age', '>=', 18], ['name', 'like', 'A%']],
      sort: ['createdAt', 'desc'],
      take: 20,
      skip: 40,
    });
    expect(sql).toContain('WHERE "age" >= $1 AND "name" LIKE $2 ORDER BY "created_at" DESC LIMIT $3 OFFSET $4');
    expect(params).toEqual([18, 'A%', 20, 40]);
  });

  it('accepts a list of sort pairs', () => {
    const { sql } = buildList(users, { sort: [['age', 'asc'], ['name', 'desc']] });
    expect(sql).toContain('ORDER BY "age" ASC, "name" DESC');
  });

  it('rejects bad sort, take and skip', () => {
    expect(() => buildList(users, { sort: ['nope', 'asc'] as never })).toThrow(ValidationError);
    expect(() => buildList(users, { sort: ['age', 'sideways'] as never })).toThrow(ValidationError);
    expect(() => buildList(users, { take: -1 })).toThrow(ValidationError);
    expect(() => buildList(users, { take: 1.5 })).toThrow(ValidationError);
    expect(() => buildList(users, { skip: '1; DROP' as never })).toThrow(ValidationError);
  });

  it('uses the column override', () => {
    expect(buildList(notes, { where: { shortCode: 'x' } }).sql).toContain('WHERE "code" = $1');
  });
});

describe('buildCount', () => {
  it('counts with and without where', () => {
    expect(buildCount(users)).toEqual({ sql: 'SELECT COUNT(*) AS "count" FROM "users"', params: [] });
    expect(buildCount(users, { where: { isActive: true } })).toEqual({
      sql: 'SELECT COUNT(*) AS "count" FROM "users" WHERE "is_active" = $1',
      params: [true],
    });
  });
});
