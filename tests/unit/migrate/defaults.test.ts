import { describe, expect, it } from 'vitest';
import { canonicalJson, jsonLiteral, normalizeDefault } from '../../../src/migrate/defaults.js';

describe('canonicalJson', () => {
  it('sorts keys at every level and drops whitespace', () => {
    expect(canonicalJson({ b: 2, a: { d: 1, c: [3, { z: 1, y: 2 }] } })).toBe('{"a":{"c":[3,{"y":2,"z":1}],"d":1},"b":2}');
  });

  it('gives the same text for objects that only differ in key order', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });
});

describe('jsonLiteral', () => {
  it('quotes the json and doubles single quotes', () => {
    expect(jsonLiteral({ name: "it's" })).toBe(`'{"name":"it''s"}'`);
  });
});

describe('normalizeDefault', () => {
  it('passes null through', () => {
    expect(normalizeDefault('text', null)).toBeNull();
  });

  it('removes casts that PostgreSQL adds to literals', () => {
    expect(normalizeDefault('text', `'member'::text`)).toBe(`'member'`);
    expect(normalizeDefault('character varying(20)', `'x'::character varying`)).toBe(`'x'`);
    expect(normalizeDefault('text', `'it''s'::text`)).toBe(`'it''s'`);
    expect(normalizeDefault('timestamp with time zone', `'2020-01-01 00:00:00+00'::timestamp with time zone`)).toBe(`'2020-01-01 00:00:00+00'`);
  });

  it('leaves expressions and plain literals alone', () => {
    expect(normalizeDefault('uuid', 'gen_random_uuid()')).toBe('gen_random_uuid()');
    expect(normalizeDefault('timestamptz', 'now()')).toBe('now()');
    expect(normalizeDefault('date', 'CURRENT_DATE')).toBe('CURRENT_DATE');
    expect(normalizeDefault('boolean', 'true')).toBe('true');
    expect(normalizeDefault('integer', '5')).toBe('5');
    expect(normalizeDefault('integer', `nextval('users_id_seq'::regclass)`)).toBe(`nextval('users_id_seq'::regclass)`);
  });

  it('does not strip a real cast on an expression', () => {
    expect(normalizeDefault('date', 'now()::date')).toBe('now()::date');
  });

  it('unquotes negative and decimal numbers on numeric columns only', () => {
    expect(normalizeDefault('integer', `'-1'::integer`)).toBe('-1');
    expect(normalizeDefault('numeric(10,2)', `'1.50'::numeric`)).toBe('1.50');
    expect(normalizeDefault('text', `'-1'::text`)).toBe(`'-1'`);
  });

  it('puts jsonb defaults in canonical form', () => {
    expect(normalizeDefault('jsonb', `'{"b": 2, "a": 1}'::jsonb`)).toBe(`'{"a":1,"b":2}'`);
    expect(normalizeDefault('jsonb', `'[1, 2]'::jsonb`)).toBe(`'[1,2]'`);
    expect(normalizeDefault('jsonb', `'{"n": "it''s"}'::jsonb`)).toBe(`'{"n":"it''s"}'`);
  });

  it('keeps a jsonb default it cannot parse', () => {
    expect(normalizeDefault('jsonb', `'not json'::jsonb`)).toBe(`'not json'`);
  });
});
