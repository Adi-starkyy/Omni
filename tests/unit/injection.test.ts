import { describe, expect, it } from 'vitest';
import { buildAdd, buildChange, buildCount, buildList, buildRemove, buildWhere } from '../../src/sql/index.js';
import { defineTable, ValidationError } from '../../src/index.js';
import { users } from '../fixtures/tables.js';

describe('injection', () => {
  const evil = "'; DROP TABLE users; --";

  it('keeps hostile values in params only', () => {
    const built = [
      buildWhere(users, { name: evil }),
      buildList(users, { where: [['name', 'like', evil]], take: 1 }),
      buildList(users, { where: [['name', 'in', [evil]]] }),
      buildAdd(users, [{ email: evil, name: evil }]),
      buildChange(users, { where: { name: evil }, set: { email: evil } }),
      buildRemove(users, { where: { email: evil } }),
      buildCount(users, { where: { name: evil } }),
    ];
    for (const { sql, params } of built) {
      expect(sql).not.toContain('DROP');
      expect(sql).not.toContain(evil);
      expect(JSON.stringify(params)).toContain('DROP TABLE');
    }
  });

  it('rejects hostile names', () => {
    expect(() => buildWhere(users, { [evil]: 1 })).toThrow(ValidationError);
    expect(() => buildList(users, { sort: [evil, 'asc'] as never })).toThrow(ValidationError);
    expect(() => buildChange(users, { where: { id: 'x' }, set: { [evil]: 1 } as never })).toThrow(ValidationError);
    expect(() => defineTable({ name: evil, fields: { id: { type: 'uuid' } } })).toThrow(ValidationError);
    expect(() => defineTable({ name: 't', fields: { [evil]: { type: 'text' } } })).toThrow(ValidationError);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', column: evil } } })).toThrow(ValidationError);
  });
});
