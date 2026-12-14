import { describe, expect, it } from 'vitest';
import { buildAdd, buildUpsert } from '../../src/sql/index.js';
import { isKeyField, primaryKeyFields, primaryKeyOf, sameFields, uniqueKeysOf } from '../../src/schema/keys.js';
import { connect, defineTable, ValidationError } from '../../src/index.js';
import { memberNotes, teamMembers, users } from '../fixtures/tables.js';

const pairs = defineTable({ name: 'pairs', fields: { a: { type: 'integer' }, b: { type: 'text' }, note: { type: 'text' } }, primaryKey: ['a', 'b'] });

describe('key helpers', () => {
  it('primaryKeyFields lists one, several or no fields', () => {
    expect(primaryKeyFields(users)).toEqual(['id']);
    expect(primaryKeyFields(teamMembers)).toEqual(['teamId', 'userId']);
    expect(primaryKeyFields(defineTable({ name: 'x', fields: { a: { type: 'text' } } }))).toEqual([]);
  });

  it('primaryKeyOf is only for a single-field key', () => {
    expect(primaryKeyOf(users)).toBe('id');
    expect(primaryKeyOf(teamMembers)).toBeUndefined();
  });

  it('isKeyField covers both kinds of key', () => {
    expect(isKeyField(users, 'id')).toBe(true);
    expect(isKeyField(users, 'name')).toBe(false);
    expect(isKeyField(pairs, 'a')).toBe(true);
    expect(isKeyField(pairs, 'note')).toBe(false);
  });

  it('sameFields ignores order', () => {
    expect(sameFields(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameFields(['a', 'b'], ['a'])).toBe(false);
    expect(sameFields(['a', 'b'], ['a', 'c'])).toBe(false);
  });

  it('uniqueKeysOf gathers primary, single and composite unique rules', () => {
    expect(uniqueKeysOf(users)).toEqual([['id'], ['email']]);
    expect(uniqueKeysOf(memberNotes)).toEqual([['id'], ['teamId', 'slug']]);
    expect(uniqueKeysOf(teamMembers)).toEqual([['teamId', 'userId']]);
  });
});

describe('add() with a composite primary key', () => {
  it('requires every key field, even without "required"', () => {
    expect(() => buildAdd(pairs, [{ a: 1 }])).toThrow(/"b" is missing/);
    expect(() => buildAdd(pairs, [{ b: 'x' }])).toThrow(/"a" is missing/);
    expect(() => buildAdd(pairs, [{ a: 1, b: null }])).toThrow(ValidationError);
    expect(buildAdd(pairs, [{ a: 1, b: 'x' }]).params).toEqual([1, 'x']);
  });

  it('does not require a field that has defaultSql or default', () => {
    const { sql } = buildAdd(teamMembers, [{ teamId: 't', userId: 'u' }]);
    expect(sql).toBe(
      'INSERT INTO "team_members" ("team_id", "user_id") VALUES ($1, $2) RETURNING "team_id" AS "teamId", "user_id" AS "userId", "role", "joined_at" AS "joinedAt"',
    );
  });
});

describe('upsert with composite keys', () => {
  it('can match on all the fields of a composite primary key, in any order', () => {
    const record = { teamId: 't', userId: 'u', role: 'admin' };
    const expected = 'ON CONFLICT ("team_id", "user_id") DO UPDATE SET "role" = EXCLUDED."role"';
    expect(buildUpsert(teamMembers, record, { on: ['teamId', 'userId'] }).sql).toContain(expected);
    expect(buildUpsert(teamMembers, record, { on: ['userId', 'teamId'] }).sql).toContain('ON CONFLICT ("user_id", "team_id")');
  });

  it('can match on a composite unique rule', () => {
    const { sql } = buildUpsert(memberNotes, { teamId: 't', userId: 'u', slug: 's', body: 'b' }, { on: ['teamId', 'slug'] });
    expect(sql).toContain('ON CONFLICT ("team_id", "slug") DO UPDATE SET "user_id" = EXCLUDED."user_id", "body" = EXCLUDED."body"');
  });

  it('refuses part of a composite key, which is not unique by itself', () => {
    expect(() => buildUpsert(teamMembers, { teamId: 't', userId: 'u' }, { on: ['teamId'] })).toThrow(/not the primary key or unique/);
  });

  it('refuses fields that are not a unique rule together', () => {
    expect(() => buildUpsert(users, { email: 'a', name: 'A' }, { on: ['email', 'name'] })).toThrow(/not the primary key or unique/);
  });
});

describe('get() with a composite primary key', () => {
  // The checks happen before any query, so no database is needed.
  const db = connect('postgres://unused', { teamMembers });
  const get = (id: unknown) => db.teamMembers.get(id as never);

  it('needs an object, not a single value', async () => {
    await expect(get('abc')).rejects.toThrow(/several fields/);
    await expect(get(['a', 'b'])).rejects.toThrow(/several fields/);
    await expect(get(null)).rejects.toThrow(/needs an id/);
  });

  it('names the missing field', async () => {
    await expect(get({ teamId: 't' })).rejects.toThrow(/userId is missing or null/);
    await expect(get({ teamId: 't', userId: null })).rejects.toThrow(/userId is missing or null/);
  });

  it('names an extra field', async () => {
    await expect(get({ teamId: 't', userId: 'u', role: 'admin' })).rejects.toThrow(/extra field role/);
  });
});
