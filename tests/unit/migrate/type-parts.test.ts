import { describe, expect, it } from 'vitest';
import { typeParts } from '../../../src/index.js';

describe('typeParts', () => {
  it.each([
    ['varchar(255)', { base: 'varchar', length: 255, array: false }],
    ['char(2)', { base: 'char', length: 2, array: false }],
    ['varchar', { base: 'varchar', array: false }],
    ['numeric(10,2)', { base: 'numeric', precision: 10, scale: 2, array: false }],
    ['numeric(10)', { base: 'numeric', precision: 10, scale: 0, array: false }],
    ['numeric', { base: 'numeric', array: false }],
    ['text', { base: 'text', array: false }],
    ['double precision', { base: 'double precision', array: false }],
    ['timestamptz', { base: 'timestamptz', array: false }],
    ['text[]', { base: 'text', array: true }],
    ['varchar(10)[]', { base: 'varchar', length: 10, array: true }],
    ['numeric(5,1)[]', { base: 'numeric', precision: 5, scale: 1, array: true }],
    ['gadgets_status', { base: 'gadgets_status', array: false }],
  ])('%s', (type, expected) => {
    expect(typeParts(type)).toEqual(expected);
  });
});
