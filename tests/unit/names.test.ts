import { describe, expect, it } from 'vitest';
import { quoteName, toSnakeCase } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

describe('quoteName and toSnakeCase', () => {
  it('double-quotes safe names', () => {
    expect(quoteName('users')).toBe('"users"');
    expect(quoteName('_x9')).toBe('"_x9"');
  });

  it.each(['', '1abc', 'a b', 'a"b', 'users; DROP TABLE users', "a'b", 'a-b', 'x'.repeat(64), 'ünï'])(
    'rejects %j',
    (name) => {
      expect(() => quoteName(name)).toThrow(ValidationError);
    },
  );

  it('maps camelCase to snake_case', () => {
    expect(toSnakeCase('createdAt')).toBe('created_at');
    expect(toSnakeCase('userId')).toBe('user_id');
    expect(toSnakeCase('userID')).toBe('user_id');
    expect(toSnakeCase('HTMLParser')).toBe('html_parser');
    expect(toSnakeCase('email')).toBe('email');
  });
});
