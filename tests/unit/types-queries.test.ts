import { describe, expect, expectTypeOf, it } from 'vitest';
import { connect } from '../../src/index.js';
import { orders, posts, users } from '../fixtures/tables.js';

describe('types of select, aggregate, upsert and increment', () => {
  // connect() does not open a connection until the first query, so this needs no database.
  const db = connect('postgres://unused', { users, posts, orders });

  it('select narrows the result to the chosen fields', () => {
    const check = async () => {
      const some = await db.users.list({ select: ['id', 'name', 'age'] });
      expectTypeOf(some[0]).toEqualTypeOf<{ id: string; name: string; age: number | null }>();

      const one = await db.users.first({ select: ['email'] });
      expectTypeOf(one).toEqualTypeOf<{ email: string } | null>();

      // without select nothing changes
      const whole = await db.users.list();
      expectTypeOf(whole[0].email).toEqualTypeOf<string>();
      expectTypeOf(whole[0].createdAt).toEqualTypeOf<Date>();
    };
    expect(check).toBeTypeOf('function');
  });

  it('aggregate: count is a number, sum and avg are text, min and max keep the field type', () => {
    const check = async () => {
      const rows = await db.orders.aggregate({
        groupBy: ['status'],
        compute: { n: ['count'], revenue: ['sum', 'total'], typical: ['avg', 'qty'], biggest: ['max', 'total'], first: ['min', 'placedOn'] },
      });
      expectTypeOf(rows[0]).toEqualTypeOf<{
        status: string;
        n: number;
        revenue: string | null;
        typical: string | null;
        biggest: string | null;
        first: string | null;
      }>();

      const single = await db.orders.aggregate({ compute: { n: ['count', 'placedOn'] } });
      expectTypeOf(single[0]).toEqualTypeOf<{ n: number }>();
    };
    expect(check).toBeTypeOf('function');
  });

  it('wrong aggregate, select, upsert and set calls do not compile', () => {
    const never = () => {
      // @ts-expect-error unknown field in select
      db.users.list({ select: ['nope'] });
      // @ts-expect-error sum needs a number field
      db.orders.aggregate({ compute: { n: ['sum', 'status'] } });
      // @ts-expect-error unknown function
      db.orders.aggregate({ compute: { n: ['median', 'total'] } });
      // @ts-expect-error unknown groupBy field
      db.orders.aggregate({ groupBy: ['nope'], compute: { n: ['count'] } });
      // @ts-expect-error cannot sort by something that is neither grouped nor calculated
      db.orders.aggregate({ groupBy: ['status'], compute: { n: ['count'] }, sort: ['total', 'asc'] });
      // @ts-expect-error unknown field in on
      db.users.upsert({ email: 'a@x.com', name: 'A' }, { on: ['nope'] });
      // @ts-expect-error the record is missing a required field
      db.users.upsert({ email: 'a@x.com' }, { on: ['email'] });
      // @ts-expect-error increment only works on number fields
      db.orders.change({ everything: true, set: { status: { increment: 1 } } });
      // @ts-expect-error lock is 'update' or 'share'
      db.users.list({ lock: 'banana' });

      // These all compile:
      db.users.list({ where: [['age', 'between', [18, 65]]], select: ['id'], distinct: true, lock: undefined });
      db.users.list({ lock: 'update', take: 1 });
      db.users.upsert({ email: 'a@x.com', name: 'A' }, { on: ['email'], update: ['name'] });
      db.orders.change({ where: { id: 1 }, set: { qty: { increment: 1 }, total: { decrement: '1.50' }, status: 'paid' } });
      db.orders.aggregate({ groupBy: ['status'], compute: { n: ['count'] }, sort: [['status', 'asc'], ['n', 'desc']], take: 3 });
    };
    expect(never).toBeTypeOf('function');
  });
});
