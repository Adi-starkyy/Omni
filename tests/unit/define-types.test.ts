import { describe, expect, it } from 'vitest';
import { defineTable, ValidationError } from '../../src/index.js';

const define = (field: Record<string, unknown>, tableName = 't') => () => defineTable({ name: tableName, fields: { f: field } } as never);

describe('defineTable: length, fixed, precision, scale', () => {
  it('accepts valid settings', () => {
    expect(define({ type: 'text', length: 255 })).not.toThrow();
    expect(define({ type: 'text', length: 2, fixed: true })).not.toThrow();
    expect(define({ type: 'decimal', precision: 10, scale: 2 })).not.toThrow();
    expect(define({ type: 'decimal', precision: 10 })).not.toThrow();
    expect(define({ type: 'decimal', precision: 5, scale: 5 })).not.toThrow();
  });

  it.each([
    ['length on a number', { type: 'integer', length: 5 }],
    ['length 0', { type: 'text', length: 0 }],
    ['a length with decimals', { type: 'text', length: 1.5 }],
    ['a length that is text', { type: 'text', length: '5' }],
    ['a length that is too big', { type: 'text', length: 10485761 }],
    ['fixed without length', { type: 'text', fixed: true }],
    ['fixed that is not true or false', { type: 'text', length: 2, fixed: 'yes' }],
    ['precision on text', { type: 'text', precision: 5 }],
    ['scale without precision', { type: 'decimal', scale: 2 }],
    ['scale bigger than precision', { type: 'decimal', precision: 3, scale: 4 }],
    ['a negative scale', { type: 'decimal', precision: 3, scale: -1 }],
    ['precision 0', { type: 'decimal', precision: 0 }],
    ['precision 1001', { type: 'decimal', precision: 1001 }],
    ['a precision with decimals', { type: 'decimal', precision: 2.5 }],
  ])('rejects %s', (_label, field) => {
    expect(define(field)).toThrow(ValidationError);
  });
});

describe('defineTable: array', () => {
  it.each(['text', 'integer', 'smallint', 'bigint', 'boolean', 'uuid', 'decimal', 'real', 'double'])('accepts a list of %s', (type) => {
    expect(define({ type, array: true })).not.toThrow();
  });

  it.each(['json', 'date', 'time', 'datetime', 'timestamp', 'interval', 'bytea', 'inet'])('rejects a list of %s', (type) => {
    expect(define({ type, array: true })).toThrow(/"array" only works for/);
  });

  it('rejects an enum list', () => {
    expect(define({ type: 'enum', values: ['a'], array: true })).toThrow(/"array" only works for/);
  });

  it.each([
    ['auto', { type: 'integer', array: true, auto: true }],
    ['min', { type: 'integer', array: true, min: 0 }],
    ['oneOf', { type: 'text', array: true, oneOf: ['a'] }],
    ['a default that is not a list', { type: 'text', array: true, default: 'a' }],
    ['array that is not true or false', { type: 'text', array: 'yes' }],
  ])('rejects a list with %s', (_label, field) => {
    expect(define(field)).toThrow(ValidationError);
  });

  it('accepts array: false on any type', () => {
    expect(define({ type: 'json', array: false })).not.toThrow();
  });

  it('accepts a list default', () => {
    expect(define({ type: 'text', array: true, default: ['a'] })).not.toThrow();
  });
});

describe('defineTable: enum', () => {
  it('accepts values, and a default that is one of them', () => {
    expect(define({ type: 'enum', values: ['a', 'b'] })).not.toThrow();
    expect(define({ type: 'enum', values: ['a', 'b'], default: 'b' })).not.toThrow();
  });

  it.each([
    ['no values', { type: 'enum' }],
    ['empty values', { type: 'enum', values: [] }],
    ['values that are not a list', { type: 'enum', values: 'a' }],
    ['a value that is not text', { type: 'enum', values: ['a', 5] }],
    ['an empty value', { type: 'enum', values: ['a', ''] }],
    ['a repeated value', { type: 'enum', values: ['a', 'a'] }],
    ['a value over 63 bytes', { type: 'enum', values: ['x'.repeat(64)] }],
    ['a default that is not one of the values', { type: 'enum', values: ['a'], default: 'z' }],
    ['oneOf', { type: 'enum', values: ['a'], oneOf: ['a'] }],
    ['values on a text field', { type: 'text', values: ['a'] }],
  ])('rejects %s', (_label, field) => {
    expect(define(field)).toThrow(ValidationError);
  });

  it('rejects a type name that would be too long', () => {
    expect(define({ type: 'enum', values: ['a'] }, 'x'.repeat(62))).toThrow(ValidationError);
  });

  it('accepts a value of exactly 63 bytes', () => {
    expect(define({ type: 'enum', values: ['x'.repeat(63)] })).not.toThrow();
  });
});

describe('defineTable: the other new types', () => {
  it.each(['smallint', 'real', 'double'])('%s accepts min, max and default', (type) => {
    expect(define({ type, min: 0, max: 10, default: 5 })).not.toThrow();
  });

  it.each(['time', 'datetime', 'interval', 'bytea', 'inet'])('%s is a known type', (type) => {
    expect(define({ type })).not.toThrow();
  });

  it('smallint can be auto, a real cannot', () => {
    expect(define({ type: 'smallint', auto: true })).not.toThrow();
    expect(define({ type: 'real', auto: true })).toThrow(/"auto" only works for/);
  });

  it('min and max are still refused on text', () => {
    expect(define({ type: 'text', min: 1 })).toThrow(/only work for/);
  });
});
