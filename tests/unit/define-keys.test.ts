import { describe, expect, it } from 'vitest';
import { defineTable, ValidationError } from '../../src/index.js';

const fields = { a: { type: 'integer' }, b: { type: 'text' }, c: { type: 'text', required: true } } as const;
const define = (extra: Record<string, unknown>) => () => defineTable({ name: 't', fields, ...extra } as never);

describe('defineTable: table settings', () => {
  it('rejects a setting it does not know (a typo would otherwise be ignored)', () => {
    expect(define({ foriegnKeys: [] })).toThrow(/unknown setting "foriegnKeys"/);
  });
});

describe('defineTable: primaryKey', () => {
  it('accepts two or more real fields', () => {
    expect(define({ primaryKey: ['a', 'b'] })).not.toThrow();
    expect(define({ primaryKey: ['a', 'b', 'c'] })).not.toThrow();
  });

  it.each([
    ['one field only', ['a']],
    ['not a list', 'a'],
    ['an unknown field', ['a', 'nope']],
    ['a repeated field', ['a', 'a']],
    ['a non-text field name', ['a', 5]],
  ])('rejects %s', (_label, primaryKey) => {
    expect(define({ primaryKey })).toThrow(ValidationError);
  });

  it('explains that one field uses primary: true', () => {
    expect(define({ primaryKey: ['a'] })).toThrow(/at least two field names/);
  });

  it('cannot be mixed with a field marked primary', () => {
    const mixed = () => defineTable({ name: 't', fields: { a: { type: 'integer', primary: true }, b: { type: 'text' } }, primaryKey: ['a', 'b'] } as never);
    expect(mixed).toThrow(/both "primaryKey" and a field marked "primary"/);
  });

  it('points to primaryKey when two fields are marked primary', () => {
    const two = () => defineTable({ name: 't', fields: { a: { type: 'integer', primary: true }, b: { type: 'integer', primary: true } } });
    expect(two).toThrow(/primaryKey: \['a', 'b'\]/);
  });
});

describe('defineTable: unique over several fields', () => {
  it('accepts lists of two or more real fields', () => {
    expect(define({ unique: [['a', 'b'], ['b', 'c']] })).not.toThrow();
    expect(define({ unique: [] })).not.toThrow();
  });

  it.each([
    ['not a list', 'a'],
    ['a rule with one field', [['a']]],
    ['an unknown field', [['a', 'nope']]],
    ['a repeated field', [['a', 'a']]],
    ['the same rule twice', [['a', 'b'], ['a', 'b']]],
    ['the same rule twice in another order', [['a', 'b'], ['b', 'a']]],
  ])('rejects %s', (_label, unique) => {
    expect(define({ unique })).toThrow(ValidationError);
  });
});

describe('defineTable: foreignKeys over several fields', () => {
  const key = { fields: ['a', 'b'], refTable: 'other', refFields: ['x', 'y'] };

  it('accepts a complete foreign key, with or without onDelete', () => {
    expect(define({ foreignKeys: [key] })).not.toThrow();
    expect(define({ foreignKeys: [{ ...key, onDelete: 'cascade' }] })).not.toThrow();
    expect(define({ foreignKeys: [{ ...key, onDelete: 'setNull' }] })).not.toThrow(); // a and b are both nullable
  });

  it.each([
    ['not a list', {}],
    ['an entry that is not an object', [null]],
    ['an unknown setting', [{ ...key, refTabel: 'x' }]],
    ['one field only', [{ ...key, fields: ['a'], refFields: ['x'] }]],
    ['an unknown field', [{ ...key, fields: ['a', 'nope'] }]],
    ['a missing refTable', [{ fields: key.fields, refFields: key.refFields }]],
    ['an unsafe refTable', [{ ...key, refTable: 'bad"name' }]],
    ['fewer refFields than fields', [{ ...key, refFields: ['x'] }]],
    ['no refFields', [{ fields: key.fields, refTable: 'other' }]],
    ['an unsafe refField', [{ ...key, refFields: ['x', 'y"; DROP TABLE t; --'] }]],
    ['a repeated refField', [{ ...key, refFields: ['x', 'x'] }]],
    ['an unknown onDelete', [{ ...key, onDelete: 'explode' }]],
    ['setNull on a required field', [{ ...key, fields: ['a', 'c'], onDelete: 'setNull' }]],
  ])('rejects %s', (_label, foreignKeys) => {
    expect(define({ foreignKeys })).toThrow(ValidationError);
  });

  it('rejects setNull on a field that is part of the primary key', () => {
    expect(define({ primaryKey: ['a', 'b'], foreignKeys: [{ ...key, onDelete: 'setNull' }] })).toThrow(/can never be null/);
  });
});
