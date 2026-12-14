import { describe, expect, it } from 'vitest';
import { buildList } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

const ALL = '"id", "email", "name", "age", "is_active" AS "isActive", "created_at" AS "createdAt"';

describe('buildList: select', () => {
  it('selects only the given fields, in the order given', () => {
    expect(buildList(users, { select: ['name', 'id'] }).sql).toBe('SELECT "name", "id" FROM "users"');
  });

  it('still aliases fields whose column has another name', () => {
    expect(buildList(users, { select: ['createdAt', 'isActive'] }).sql).toBe(
      'SELECT "created_at" AS "createdAt", "is_active" AS "isActive" FROM "users"',
    );
  });

  it('selects everything when select is left out', () => {
    expect(buildList(users, {}).sql).toBe(`SELECT ${ALL} FROM "users"`);
  });

  it.each([
    ['an empty list', []],
    ['not a list', 'id'],
    ['an unknown field', ['nope']],
    ['a repeated field', ['id', 'id']],
    ['an unsafe name', ['id"; DROP TABLE users; --']],
  ])('rejects %s', (_label, select) => {
    expect(() => buildList(users, { select: select as never })).toThrow(ValidationError);
  });
});

describe('buildList: distinct', () => {
  it('adds DISTINCT', () => {
    expect(buildList(users, { select: ['age'], distinct: true, sort: ['age', 'asc'] }).sql).toBe(
      'SELECT DISTINCT "age" FROM "users" ORDER BY "age" ASC',
    );
  });

  it('works without select, over the whole row', () => {
    expect(buildList(users, { distinct: true, sort: ['name', 'desc'] }).sql).toBe(`SELECT DISTINCT ${ALL} FROM "users" ORDER BY "name" DESC`);
  });

  it('refuses to sort by a field that is not selected (PostgreSQL would fail)', () => {
    expect(() => buildList(users, { select: ['age'], distinct: true, sort: ['name', 'asc'] })).toThrow(/only sort by selected fields/);
  });

  it('lets a non-distinct query sort by an unselected field', () => {
    expect(buildList(users, { select: ['age'], sort: ['name', 'asc'] }).sql).toBe('SELECT "age" FROM "users" ORDER BY "name" ASC');
  });

  it('rejects a value that is not true or false', () => {
    expect(() => buildList(users, { distinct: 'yes' as never })).toThrow(ValidationError);
  });
});

describe('buildList: lock', () => {
  it('adds FOR UPDATE and FOR SHARE at the very end', () => {
    expect(buildList(users, { where: { id: 'x' }, take: 1, lock: 'update' }).sql).toBe(
      `SELECT ${ALL} FROM "users" WHERE "id" = $1 LIMIT $2 FOR UPDATE`,
    );
    expect(buildList(users, { lock: 'share' }).sql).toBe(`SELECT ${ALL} FROM "users" FOR SHARE`);
  });

  it.each(['banana', 'toString', '', 5, null])('rejects the lock %s', (lock) => {
    expect(() => buildList(users, { lock: lock as never })).toThrow(ValidationError);
  });

  it('cannot be combined with distinct', () => {
    expect(() => buildList(users, { distinct: true, lock: 'update' })).toThrow(/distinct/);
  });
});
