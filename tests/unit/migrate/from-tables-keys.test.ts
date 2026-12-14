import { describe, expect, it } from 'vitest';
import { modelFromTables } from '../../../src/migrate/from-tables.js';
import { defineTable } from '../../../src/index.js';
import { allTables, memberNotes, teamMembers } from '../../fixtures/tables.js';

const model = modelFromTables(Object.values(allTables));
const tableNamed = (name: string) => model.tables.find((t) => t.name === name)!;

describe('modelFromTables: keys over several fields', () => {
  it('lists a composite primary key as its columns, in order', () => {
    expect(tableNamed('team_members').primaryKey).toEqual(['team_id', 'user_id']);
  });

  it('never allows null in a composite primary key, even without "required"', () => {
    const pairs = defineTable({ name: 'pairs', fields: { a: { type: 'integer' }, b: { type: 'integer' }, c: { type: 'text' } }, primaryKey: ['a', 'b'] });
    const columns = modelFromTables([pairs]).tables[0].columns;
    expect(columns.map((c) => [c.name, c.nullable])).toEqual([['a', false], ['b', false], ['c', true]]);
  });

  it('lists a composite unique rule next to the single ones', () => {
    expect(tableNamed('member_notes').unique).toEqual([['team_id', 'slug']]);
    expect(tableNamed('users').unique).toEqual([['email']]);
  });

  it('lists a multi-field foreign key with its columns on both sides', () => {
    expect(tableNamed('member_notes').foreignKeys).toEqual([
      { columns: ['team_id', 'user_id'], refTable: 'team_members', refColumns: ['team_id', 'user_id'], onDelete: 'cascade' },
    ]);
  });

  it('uses "no action" when a multi-field foreign key has no onDelete', () => {
    const child = defineTable({
      name: 'child',
      fields: { x: { type: 'integer' }, y: { type: 'integer' } },
      foreignKeys: [{ fields: ['x', 'y'], refTable: 'parent', refFields: ['x', 'y'] }],
    });
    expect(modelFromTables([child]).tables[0].foreignKeys[0].onDelete).toBe('no action');
  });

  it('keeps a defaultSql expression as written', () => {
    expect(tableNamed('team_members').columns.find((c) => c.name === 'joined_at')?.default).toBe('clock_timestamp()');
    const table = defineTable({ name: 't', fields: { at: { type: 'timestamp', defaultSql: "  now() + interval '1 day' " } } });
    expect(modelFromTables([table]).tables[0].columns[0].default).toBe("now() + interval '1 day'");
  });

  it('leaves the other tables of the model alone', () => {
    expect(tableNamed('users').primaryKey).toEqual(['id']);
    expect(modelFromTables([teamMembers, memberNotes]).tables).toHaveLength(2);
  });
});
