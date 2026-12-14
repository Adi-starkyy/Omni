import { describe, expect, it } from 'vitest';
import { buildChange } from '../../src/sql/index.js';
import { ValidationError } from '../../src/index.js';
import { bulk, notes, orders } from '../fixtures/tables.js';

describe('buildChange: increment and decrement', () => {
  it('adds in the database, not in JavaScript', () => {
    expect(buildChange(bulk, { where: { label: 'a' }, set: { n: { increment: 1 } } })).toEqual({
      sql: 'UPDATE "bulk" SET "n" = "n" + $1 WHERE "label" = $2 RETURNING "id", "label", "n"',
      params: [1, 'a'],
    });
  });

  it('subtracts with decrement', () => {
    expect(buildChange(bulk, { where: { label: 'a' }, set: { n: { decrement: 3 } } }).sql).toContain('"n" = "n" - $1');
  });

  it('mixes with plain values and keeps the numbering', () => {
    const { sql, params } = buildChange(orders, { where: { id: 7 }, set: { status: 'paid', qty: { increment: 2 } } });
    expect(sql).toContain('SET "status" = $1, "qty" = "qty" + $2 WHERE "id" = $3');
    expect(params).toEqual(['paid', 2, 7]);
  });

  it('accepts decimal and bigint amounts as text', () => {
    expect(buildChange(orders, { everything: true, set: { total: { increment: '1.50' } } }).params).toEqual(['1.50']);
    expect(buildChange(notes, { everything: true, set: { views: { increment: '5' } } }).params).toEqual(['5']);
    expect(buildChange(orders, { everything: true, set: { total: { decrement: 0.25 } } }).params).toEqual([0.25]);
  });

  it('leaves a json value that looks like an increment alone', () => {
    expect(buildChange(notes, { everything: true, set: { data: { increment: 1 } } }).params).toEqual(['{"increment":1}']);
  });

  it('treats null as an ordinary value', () => {
    expect(buildChange(orders, { everything: true, set: { placedOn: null } }).sql).toContain('"placed_on" = $1');
  });

  it.each([
    ['decimals on an integer field', { qty: { increment: 1.5 } }],
    ['NaN', { qty: { increment: Number.NaN } }],
    ['Infinity on a decimal field', { total: { increment: Number.POSITIVE_INFINITY } }],
    ['text that is not a number', { total: { increment: 'abc' } }],
    ['no amount', { qty: { increment: undefined } }],
    ['a null amount', { qty: { increment: null } }],
    ['both increment and decrement', { qty: { increment: 1, decrement: 1 } }],
    ['another key', { qty: { add: 1 } }],
    ['an empty object', { qty: {} }],
  ])('rejects %s', (_label, set) => {
    expect(() => buildChange(orders, { everything: true, set: set as never })).toThrow(ValidationError);
  });
});
