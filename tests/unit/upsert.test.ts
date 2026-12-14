import { describe, expect, it } from 'vitest';
import { buildUpsert } from '../../src/sql/index.js';
import { defineTable, ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

const RETURNING = 'RETURNING "id", "email", "name", "age", "is_active" AS "isActive", "created_at" AS "createdAt"';

describe('buildUpsert', () => {
  it('updates every field that was given, except the matching ones', () => {
    expect(buildUpsert(users, { email: 'a@x.com', name: 'A', age: 3 }, { on: ['email'] })).toEqual({
      sql:
        'INSERT INTO "users" ("email", "name", "age") VALUES ($1, $2, $3) ' +
        `ON CONFLICT ("email") DO UPDATE SET "name" = EXCLUDED."name", "age" = EXCLUDED."age" ${RETURNING}`,
      params: ['a@x.com', 'A', 3],
    });
  });

  it('only overwrites the fields listed in update', () => {
    const { sql } = buildUpsert(users, { email: 'a@x.com', name: 'A', age: 3 }, { on: ['email'], update: ['age'] });
    expect(sql).toContain('DO UPDATE SET "age" = EXCLUDED."age" RETURNING');
    expect(sql).not.toContain('"name" = EXCLUDED');
  });

  it('can match on the primary key', () => {
    expect(buildUpsert(users, { id: 'x', email: 'a@x.com', name: 'A' }, { on: ['id'] }).sql).toContain('ON CONFLICT ("id") DO UPDATE SET "email" = EXCLUDED."email", "name" = EXCLUDED."name"');
  });

  it('still returns the row when there is nothing to change', () => {
    const tags = defineTable({ name: 'tags', fields: { name: { type: 'text', primary: true } } });
    expect(buildUpsert(tags, { name: 'news' }, { on: ['name'] }).sql).toBe(
      'INSERT INTO "tags" ("name") VALUES ($1) ON CONFLICT ("name") DO UPDATE SET "name" = EXCLUDED."name" RETURNING "name"',
    );
  });

  it('checks the record like add() does', () => {
    expect(() => buildUpsert(users, { email: 'a@x.com' }, { on: ['email'] })).toThrow(/"name" is missing/);
    expect(() => buildUpsert(users, null as never, { on: ['email'] })).toThrow(ValidationError);
    expect(() => buildUpsert(users, { email: 'a@x.com', name: 'A', nope: 1 }, { on: ['email'] })).toThrow(ValidationError);
  });

  it('refuses a single field that is not primary or unique', () => {
    expect(() => buildUpsert(users, { email: 'a@x.com', name: 'A' }, { on: ['name'] })).toThrow(/not the primary key or unique/);
  });

  it.each([
    ['no options', undefined],
    ['no on', {}],
    ['an empty on', { on: [] }],
    ['an unknown on field', { on: ['nope'] }],
    ['a repeated on field', { on: ['email', 'email'] }],
    ['an empty update', { on: ['email'], update: [] }],
    ['an unknown update field', { on: ['email'], update: ['nope'] }],
  ])('rejects %s', (_label, options) => {
    expect(() => buildUpsert(users, { email: 'a@x.com', name: 'A' }, options as never)).toThrow(ValidationError);
  });
});
