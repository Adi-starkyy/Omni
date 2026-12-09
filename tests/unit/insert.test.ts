import { describe, expect, it } from 'vitest';
import { MAX_PARAMS, buildAdd, buildAddBatches, buildCreateTable } from '../../src/sql/index.js';
import { defineTable, ValidationError } from '../../src/index.js';
import { bulk, notes, users } from '../fixtures/tables.js';

describe('buildAdd', () => {
  it('maps fields to snake_case columns and returns field names', () => {
    const { sql, params } = buildAdd(users, [{ email: 'a@x.com', name: 'Asha', isActive: false }]);
    expect(sql).toBe(
      'INSERT INTO "users" ("email", "name", "is_active") VALUES ($1, $2, $3) ' +
        'RETURNING "id", "email", "name", "age", "is_active" AS "isActive", "created_at" AS "createdAt"',
    );
    expect(params).toEqual(['a@x.com', 'Asha', false]);
  });

  it('uses DEFAULT for fields a record leaves out', () => {
    const { sql, params } = buildAdd(users, [
      { email: 'a', name: 'A', age: 30 },
      { email: 'b', name: 'B' },
    ]);
    expect(sql).toContain('("email", "name", "age") VALUES ($1, $2, $3), ($4, $5, DEFAULT)');
    expect(params).toEqual(['a', 'A', 30, 'b', 'B']);
  });

  it('passes null as a parameter', () => {
    expect(buildAdd(users, [{ email: 'a', name: 'A', age: null }]).params).toEqual(['a', 'A', null]);
  });

  it('can insert a record with nothing but defaults', () => {
    const { sql, params } = buildAdd(bulk, [{ label: 'x', n: 1 }]);
    expect(params).toEqual(['x', 1]);
    const empty = buildAdd(defineTable({ name: 't', fields: { id: { type: 'uuid', primary: true, auto: true } } }), [{}, {}]);
    expect(empty.sql).toContain('INSERT INTO "t" ("id") VALUES (DEFAULT), (DEFAULT)');
    expect(sql).toContain('"label", "n"');
  });

  it('turns json values into JSON text (arrays would otherwise become PG arrays)', () => {
    const { params } = buildAdd(notes, [{ title: 't', summary: 's', data: [1, 2, 3] }]);
    expect(params).toEqual(['t', 's', '[1,2,3]']);
  });

  it('checks required fields before building anything', () => {
    expect(() => buildAdd(users, [{ name: 'A' } as never])).toThrow(/"email" is missing/);
    expect(() => buildAdd(users, [{ email: 'a', name: null } as never])).toThrow(/"name" is missing/);
    expect(() => buildAdd(users, [{ email: 'a', name: 'A', nope: 1 } as never])).toThrow(/no field called "nope"/);
    expect(() => buildAdd(users, ['x' as never])).toThrow(ValidationError);
  });

  it('enforces requiredOnCreate even though the column is nullable', () => {
    expect(() => buildAdd(notes, [{ title: 't' } as never])).toThrow(/requiredOnCreate/);
    expect(() => buildAdd(notes, [{ title: 't', summary: null } as never])).toThrow(/"summary"/);
    expect(buildAdd(notes, [{ title: 't', summary: 's' }]).params).toEqual(['t', 's']);
    expect(buildCreateTable(notes).sql).toContain('"summary" TEXT,'); // no NOT NULL in the database
  });

  it('refuses an empty list with a clear message', () => {
    expect(() => buildAdd(users, [])).toThrow(/at least one record/);
    expect(() => buildAddBatches(users, [])).toThrow(/at least one record/);
  });
});

describe('buildAddBatches', () => {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ label: `l${i}`, n: i }));
  const oneColumn = defineTable({ name: 't', fields: { v: { type: 'integer', required: true } } });
  const oneRows = (count: number) => Array.from({ length: count }, (_, i) => ({ v: i }));

  it('stays in one statement exactly at the limit', () => {
    const batches = buildAddBatches(oneColumn, oneRows(MAX_PARAMS));
    expect(batches).toHaveLength(1);
    expect(batches[0].params).toHaveLength(MAX_PARAMS);
  });

  it('splits one row over the limit', () => {
    const batches = buildAddBatches(oneColumn, oneRows(MAX_PARAMS + 1));
    expect(batches.map((b) => b.params.length)).toEqual([MAX_PARAMS, 1]);
    expect(batches[1].sql).toContain('VALUES ($1)'); // numbering restarts in each statement
  });

  it('never exceeds the limit with several columns', () => {
    const batches = buildAddBatches(bulk, rows(70_000)); // 2 columns -> 140,000 parameters
    expect(batches.length).toBe(3);
    for (const batch of batches) expect(batch.params.length).toBeLessThanOrEqual(MAX_PARAMS);
    expect(batches.reduce((sum, b) => sum + b.params.length, 0)).toBe(140_000);
  });

  it('respects a custom limit', () => {
    expect(buildAddBatches(bulk, rows(5), 4).map((b) => b.params.length)).toEqual([4, 4, 2]);
  });
});
