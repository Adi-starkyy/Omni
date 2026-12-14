import { describe, expect, it } from 'vitest';
import { sortByReferences } from '../../src/client/registry.js';
import { connect, defineTable, ValidationError } from '../../src/index.js';
import { memberNotes, teamMembers, teams, users } from '../fixtures/tables.js';

// connect() checks the tables but does not open a connection until the first query.
const register = (tables: Record<string, unknown>) => () => connect('postgres://unused', tables as never);

describe('sortByReferences', () => {
  it('puts a table after the tables its multi-field foreign key points at', () => {
    const order = sortByReferences([memberNotes, teamMembers, teams, users]).map((t) => t.name);
    expect(order.indexOf('team_members')).toBeLessThan(order.indexOf('member_notes'));
    expect(order.indexOf('teams')).toBeLessThan(order.indexOf('team_members'));
    expect(order.indexOf('users')).toBeLessThan(order.indexOf('team_members'));
  });
});

describe('checkRegistry: multi-field foreign keys', () => {
  const parent = defineTable({ name: 'parent', fields: { a: { type: 'integer' }, b: { type: 'text' }, c: { type: 'text' } }, primaryKey: ['a', 'b'] });
  const child = (refTable: string, refFields: string[], fields = ['x', 'y']) =>
    defineTable({
      name: 'child',
      fields: { x: { type: 'integer' }, y: { type: 'text' }, z: { type: 'text' } },
      foreignKeys: [{ fields, refTable, refFields }],
    });

  it('accepts a key that matches the other primary key, in any order', () => {
    expect(register({ parent, child: child('parent', ['a', 'b']) })).not.toThrow();
    expect(register({ parent, child: child('parent', ['b', 'a'], ['y', 'x']) })).not.toThrow();
  });

  it('accepts a key that matches a composite unique rule', () => {
    const other = defineTable({ name: 'other', fields: { a: { type: 'integer' }, b: { type: 'text' } }, unique: [['a', 'b']] });
    expect(register({ other, child: child('other', ['a', 'b']) })).not.toThrow();
  });

  it('rejects a table that is not registered', () => {
    expect(register({ child: child('parent', ['a', 'b']) })).toThrow(/not registered/);
  });

  it('rejects a field that does not exist on the other table', () => {
    expect(register({ parent, child: child('parent', ['a', 'nope']) })).toThrow(/does not exist/);
  });

  it('rejects fields whose types differ', () => {
    expect(register({ parent, child: child('parent', ['b', 'a']) })).toThrow(/types must match/);
  });

  it('rejects fields that are not a key of the other table', () => {
    expect(register({ parent, child: child('parent', ['a', 'c']) })).toThrow(/not its primary key or a unique rule/);
  });

  it('fails with a ValidationError', () => {
    expect(register({ child: child('parent', ['a', 'b']) })).toThrow(ValidationError);
  });
});

describe('checkRegistry: relations and composite primary keys', () => {
  it('explains that relations need a single-field primary key', () => {
    const group = defineTable({
      name: 'groups',
      fields: { a: { type: 'integer' }, b: { type: 'integer' } },
      primaryKey: ['a', 'b'],
      hasMany: { items: { table: 'items', key: 'groupA' } },
    });
    const item = defineTable({ name: 'items', fields: { id: { type: 'integer', primary: true }, groupA: { type: 'integer' } } });
    expect(register({ group, item })).toThrow(/single field/);
  });
});
