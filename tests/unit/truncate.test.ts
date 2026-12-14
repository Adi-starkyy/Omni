import { describe, expect, it } from 'vitest';
import { UnsafeOperationError } from '../../src/index.js';
import { buildTruncate } from '../../src/sql/index.js';
import { users } from '../fixtures/tables.js';

describe('buildTruncate', () => {
  it('needs everything: true', () => {
    expect(() => buildTruncate(users, {})).toThrow(UnsafeOperationError);
    expect(() => buildTruncate(users, { everything: false })).toThrow(UnsafeOperationError);
    expect(() => buildTruncate(users, undefined as never)).toThrow(UnsafeOperationError);
  });

  it('writes TRUNCATE', () => {
    expect(buildTruncate(users, { everything: true })).toEqual({ sql: 'TRUNCATE TABLE "users"', params: [] });
  });

  it('restarts counters and cascades only when asked', () => {
    expect(buildTruncate(users, { everything: true, restartIdentity: true }).sql).toBe('TRUNCATE TABLE "users" RESTART IDENTITY');
    expect(buildTruncate(users, { everything: true, cascade: true }).sql).toBe('TRUNCATE TABLE "users" CASCADE');
    expect(buildTruncate(users, { everything: true, restartIdentity: true, cascade: true }).sql).toBe(
      'TRUNCATE TABLE "users" RESTART IDENTITY CASCADE',
    );
  });
});
