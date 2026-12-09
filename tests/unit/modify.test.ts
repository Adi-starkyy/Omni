import { describe, expect, it } from 'vitest';
import { buildChange, buildRemove } from '../../src/sql/index.js';
import { UnsafeOperationError, ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

describe('buildChange and buildRemove', () => {
  it('numbers set and where placeholders in one sequence', () => {
    const { sql, params } = buildChange(users, { where: { id: 'abc' }, set: { name: 'New', isActive: false } });
    expect(sql).toBe(
      'UPDATE "users" SET "name" = $1, "is_active" = $2 WHERE "id" = $3 ' +
        'RETURNING "id", "email", "name", "age", "is_active" AS "isActive", "created_at" AS "createdAt"',
    );
    expect(params).toEqual(['New', false, 'abc']);
  });

  it('refuses to run without a condition', () => {
    for (const where of [undefined, {}, [], { or: [] }]) {
      expect(() => buildChange(users, { where, set: { name: 'x' } } as never)).toThrow(UnsafeOperationError);
      expect(() => buildRemove(users, { where } as never)).toThrow(UnsafeOperationError);
    }
    expect(() => buildRemove(users, { everything: false } as never)).toThrow(UnsafeOperationError);
  });

  it('allows everything only when asked explicitly', () => {
    expect(buildRemove(users, { everything: true })).toEqual({ sql: 'DELETE FROM "users"', params: [] });
    expect(buildChange(users, { everything: true, set: { age: null } }).sql).toContain('UPDATE "users" SET "age" = $1 RETURNING');
    expect(() => buildRemove(users, { everything: true, where: { id: 'x' } } as never)).toThrow(ValidationError);
  });

  it('builds DELETE with a condition', () => {
    expect(buildRemove(users, { where: [['age', '<', 18]] })).toEqual({ sql: 'DELETE FROM "users" WHERE "age" < $1', params: [18] });
  });

  it('rejects unknown or undefined set values', () => {
    expect(() => buildChange(users, { where: { id: 'x' }, set: { nope: 1 } as never })).toThrow(ValidationError);
    expect(() => buildChange(users, { where: { id: 'x' }, set: { age: undefined } })).toThrow(/undefined/);
    expect(() => buildChange(users, { where: { id: 'x' }, set: {} })).toThrow(/at least one field/);
  });
});
