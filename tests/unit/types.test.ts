import { describe, expect, expectTypeOf, it } from 'vitest';
import { connect } from '../../src/index.js';
import { members, notes, posts, users } from '../fixtures/tables.js';

describe('types', () => {
  // connect() does not open a connection until the first query, so this needs no database.
  const db = connect('postgres://unused', { users, posts, notes, members });

  it('RowOf: required is T, optional is T | null', () => {
    type User = Awaited<ReturnType<typeof db.users.get>>;
    expectTypeOf<NonNullable<User>['age']>().toEqualTypeOf<number | null>();
    expectTypeOf<NonNullable<User>['name']>().toEqualTypeOf<string>();
    expectTypeOf<NonNullable<User>['id']>().toEqualTypeOf<string>(); // primary key is never null
    expectTypeOf<NonNullable<User>['createdAt']>().toEqualTypeOf<Date>();
  });

  it('NewRowOf: defaults and auto fields are optional, required ones are not', () => {
    type NewUser = Parameters<typeof db.users.add>[0];
    expectTypeOf<NewUser>().toHaveProperty('email').toEqualTypeOf<string>();
    expectTypeOf<{ email: string; name: string }>().toMatchTypeOf<NewUser>(); // isActive has a default
    expectTypeOf<{ name: string }>().not.toMatchTypeOf<NewUser>(); // email is missing
    expectTypeOf<NewUser['age']>().toEqualTypeOf<number | null | undefined>();
  });

  it('requiredOnCreate is mandatory in add() but nullable in rows', () => {
    type NewNote = Parameters<typeof db.notes.add>[0];
    expectTypeOf<{ title: string }>().not.toMatchTypeOf<NewNote>();
    expectTypeOf<{ title: string; summary: string }>().toMatchTypeOf<NewNote>();
    type Note = Awaited<ReturnType<typeof db.notes.get>>;
    expectTypeOf<NonNullable<Note>['summary']>().toEqualTypeOf<string | null>();
  });

  it('an unknown field in where / sort / set does not compile', () => {
    const never = () => {
      // @ts-expect-error unknown field in where (short form)
      db.users.list({ where: { nope: 1 } });
      // @ts-expect-error unknown field in where (long form)
      db.users.list({ where: [['nope', '=', 1]] });
      // @ts-expect-error unknown field in sort
      db.users.list({ sort: ['nope', 'asc'] });
      // @ts-expect-error unknown field in set
      db.users.change({ where: { id: 'x' }, set: { nope: 1 } });
      // @ts-expect-error required field cannot be set to null
      db.users.change({ where: { id: 'x' }, set: { name: null } });
      // @ts-expect-error change needs where or everything
      db.users.change({ set: { name: 'x' } });
      // @ts-expect-error remove needs where or everything
      db.users.remove({});
      // @ts-expect-error a required field is missing
      db.users.add({ name: 'A' });
      // @ts-expect-error relation names are checked
      db.users.list({ with: ['nope'] });
      // These all compile:
      db.users.list({ where: [['age', '>=', 18]], sort: [['age', 'asc'], ['name', 'desc']], take: 1 });
      db.users.list({ where: { or: [{ age: 1 }, [['name', 'like', 'A%']]] } });
      db.users.remove({ everything: true });
    };
    expect(never).toBeTypeOf('function');
  });

  it('with: only the requested relations appear on the result', () => {
    const check = async () => {
      const plain = await db.users.list();
      expectTypeOf(plain[0]).not.toHaveProperty('posts');

      const withPosts = await db.users.list({ with: ['posts'] });
      expectTypeOf(withPosts[0].posts[0].title).toEqualTypeOf<string>();
      expectTypeOf(withPosts[0].posts[0].body).toEqualTypeOf<string | null>();

      const withAuthor = await db.posts.first({ with: ['author'] });
      expectTypeOf(withAuthor!.author).toEqualTypeOf<{ id: string; email: string; name: string; age: number | null; isActive: boolean; createdAt: Date } | null>();
      expectTypeOf(withAuthor!.author!.email).toEqualTypeOf<string>();
    };
    expect(check).toBeTypeOf('function');
  });

  it('oneOf narrows the type to the allowed values', () => {
    type Member = NonNullable<Awaited<ReturnType<typeof db.members.get>>>;
    expectTypeOf<Member['role']>().toEqualTypeOf<'admin' | 'member'>();
    const never = () => {
      // @ts-expect-error 'boss' is not one of the allowed roles
      db.members.change({ where: { id: 'x' }, set: { role: 'boss' } });
    };
    expect(never).toBeTypeOf('function');
  });
});
