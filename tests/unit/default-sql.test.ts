import { describe, expect, it } from 'vitest';
import { buildCreateTable, checkSqlExpression } from '../../src/sql/ddl.js';
import { buildAdd } from '../../src/sql/index.js';
import { defineTable, ValidationError } from '../../src/index.js';

const withDefault = (defaultSql: unknown, extra: Record<string, unknown> = {}) => () =>
  defineTable({ name: 't', fields: { n: { type: 'timestamp', defaultSql, ...extra } } } as never);

describe('defaultSql', () => {
  it('goes into CREATE TABLE inside brackets', () => {
    const table = defineTable({
      name: 'invites',
      fields: {
        id: { type: 'integer', primary: true, auto: true },
        expiresAt: { type: 'timestamp', required: true, defaultSql: "now() + interval '7 days'" },
      },
    });
    expect(buildCreateTable(table).sql).toContain(`"expires_at" TIMESTAMPTZ DEFAULT (now() + interval '7 days') NOT NULL`);
  });

  it('makes the field optional in add()', () => {
    const table = defineTable({
      name: 't',
      fields: { id: { type: 'integer', primary: true, auto: true }, at: { type: 'timestamp', required: true, defaultSql: 'now()' } },
    });
    expect(buildAdd(table, [{}]).sql).toContain('INSERT INTO "t" ("id") VALUES (DEFAULT)');
  });

  describe('accepts', () => {
    it.each([
      ['a function call', 'now()'],
      ['an expression', "now() + interval '7 days'"],
      ['brackets', '(1 + 2) * 3'],
      ['an array with a comma inside brackets', 'ARRAY[1, 2]'],
      ['a function with two arguments', 'coalesce(1, 2)'],
      ['a semicolon inside quotes', "'a;b'"],
      ['a comment marker inside quotes', "'--'"],
      ['an escaped quote', "'it''s'"],
      ['a quoted name', '"my col" + 1'],
    ])('%s', (_label, sql) => {
      expect(withDefault(sql)).not.toThrow();
      expect(checkSqlExpression('t', 'n', ` ${sql} `)).toBe(sql); // trimmed
    });
  });

  describe('rejects', () => {
    it.each([
      ['an empty string', ''],
      ['only spaces', '   '],
      ['a number', 5],
      ['null', null],
      ['a second statement', 'now(); DROP TABLE t'],
      ['a way out of the brackets', '1), "x" INTEGER DEFAULT (2'],
      ['a second column after a comma', '1, 2'],
      ['an unclosed bracket', 'now('],
      ['an unclosed square bracket', 'ARRAY[1'],
      ['a closing bracket first', ') now('],
      ['an unclosed quote', "'abc"],
      ['a line comment', 'now() -- hi'],
      ['a block comment', 'now() /* hi */'],
      ['a NUL character', 'now()\0'],
    ])('%s', (_label, sql) => {
      expect(withDefault(sql)).toThrow(ValidationError);
    });
  });

  it('cannot be combined with default or auto', () => {
    expect(withDefault('now()', { default: new Date() })).toThrow(/both "default" and "defaultSql"/);
    expect(withDefault('now()', { auto: true })).toThrow(/both "auto" and "defaultSql"/);
  });

  it('is checked again when the DDL is built, in case defineTable was skipped', () => {
    const unchecked = { name: 't', fields: { n: { type: 'text', defaultSql: 'now(); DROP TABLE t' } } } as never;
    expect(() => buildCreateTable(unchecked)).toThrow(ValidationError);
  });
});
