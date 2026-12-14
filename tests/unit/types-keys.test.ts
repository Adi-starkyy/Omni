import { describe, expect, expectTypeOf, it } from 'vitest';
import { connect, defineTable } from '../../src/index.js';
import { memberNotes, posts, teamMembers, teams, users } from '../fixtures/tables.js';

const pairs = defineTable({ name: 'pairs', fields: { a: { type: 'integer' }, b: { type: 'text' }, note: { type: 'text' } }, primaryKey: ['a', 'b'] });

describe('types of composite keys and defaultSql', () => {
  const db = connect('postgres://unused', { users, posts, teams, teamMembers, memberNotes, pairs });

  it('fields of a composite primary key are never null, other fields can be', () => {
    type Pair = Awaited<ReturnType<typeof db.pairs.add>>;
    expectTypeOf<Pair>().toEqualTypeOf<{ a: number; b: string; note: string | null }>();
  });

  it('add() requires every key field, and a defaultSql field is optional', () => {
    type NewPair = Parameters<typeof db.pairs.add>[0];
    expectTypeOf<{ a: number; b: string }>().toMatchTypeOf<NewPair>();
    expectTypeOf<{ a: number }>().not.toMatchTypeOf<NewPair>();
    expectTypeOf<{ b: string }>().not.toMatchTypeOf<NewPair>();

    type NewMember = Parameters<typeof db.teamMembers.add>[0];
    expectTypeOf<{ teamId: string; userId: string }>().toMatchTypeOf<NewMember>(); // role has a default, joinedAt has defaultSql
    expectTypeOf<{ teamId: string }>().not.toMatchTypeOf<NewMember>();
  });

  it('get() takes an object for a composite key and a plain value for a single key', () => {
    type PairKey = Parameters<typeof db.pairs.get>[0];
    expectTypeOf<PairKey>().toEqualTypeOf<{ a: number; b: string }>();
    type UserKey = Parameters<typeof db.users.get>[0];
    expectTypeOf<UserKey>().toEqualTypeOf<string>();

    const never = () => {
      // @ts-expect-error a composite key needs an object
      db.pairs.get(1);
      // @ts-expect-error every key field is needed
      db.pairs.get({ a: 1 });
      // @ts-expect-error a single key does not take an object
      db.users.get({ id: 'x' });

      // These compile:
      db.pairs.get({ a: 1, b: 'x' });
      db.teamMembers.upsert({ teamId: 't', userId: 'u' }, { on: ['teamId', 'userId'] });
      db.memberNotes.list({ where: { teamId: 't', slug: 's' } });
    };
    expect(never).toBeTypeOf('function');
  });
});
