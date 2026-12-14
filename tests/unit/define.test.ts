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

describe('defineTable checks for onDelete, min, max and oneOf', () => {
  const field = (f: object) => () => defineTable({ name: 't', fields: { a: { type: 'integer', ...f } as never } });

  it('onDelete needs refersTo and a nullable column for setNull', () => {
    expect(field({ onDelete: 'cascade' })).toThrow(/no "refersTo"/);
    expect(field({ refersTo: 'x.id', onDelete: 'explode' })).toThrow(/onDelete must be/);
    expect(field({ refersTo: 'x.id', onDelete: 'setNull', required: true })).toThrow(/setNull/);
    expect(field({ refersTo: 'x.id', onDelete: 'setNull' })).not.toThrow();
  });

  it('min and max need numbers on a numeric field, in the right order', () => {
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', min: 1 } } })).toThrow(/only work for smallint, integer, bigint, decimal, real and double/);
    expect(field({ min: 'x' })).toThrow(/must be a number/);
    expect(field({ min: 10, max: 5 })).toThrow(/bigger than/);
    expect(field({ min: 0, max: 5 })).not.toThrow();
  });

  it('oneOf needs a non-empty list of the right kind of values', () => {
    expect(() => defineTable({ name: 't', fields: { a: { type: 'boolean', oneOf: [1] } } })).toThrow(/only works for text and integer/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', oneOf: [] } } })).toThrow(/at least one/);
    expect(() => defineTable({ name: 't', fields: { a: { type: 'text', oneOf: [1] } } })).toThrow(/must be a string/);
    expect(field({ oneOf: [1, 2] })).not.toThrow();
  });
});
