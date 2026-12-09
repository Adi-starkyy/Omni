import { describe, expect, it } from 'vitest';
import { defineTable, ValidationError } from '../../src/index.js';

describe('defineTable checks', () => {
  it('catches common mistakes with plain messages', () => {
    expect(() => defineTable({ name: 't', fields: { a: { type: 'nope' as never } } })).toThrow(/unknown type/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', primry: true } as never } })).toThrow(/unknown setting "primry"/);
    expect(() => defineTable({ name: 't', fields: { or: { type: 'text' } } })).toThrow(/"or"/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', auto: true } } })).toThrow(/auto/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'uuid', primary: true }, b: { type: 'uuid', primary: true } } })).toThrow(/more than one primary/);
    expect(() => defineTable({ name: 't', fields: { aB: { type: 'text' }, a_b: { type: 'text' } } })).toThrow(/same column|use the column/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'uuid', auto: true, requiredOnCreate: true } } })).toThrow(ValidationError);
  });

  it('returns the same object it was given', () => {
    const input = { name: 't', fields: { a: { type: 'text' } } } as const;
    expect(defineTable(input)).toBe(input);
  });
});

