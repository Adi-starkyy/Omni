import { describe, expect, expectTypeOf, it } from 'vitest';
import { connect } from '../../src/index.js';
import { gadgets } from '../fixtures/tables.js';

describe('types of the newer field types', () => {
  // connect() does not open a connection until the first query, so this needs no database.
  const db = connect('postgres://unused', { gadgets });
  type Gadget = Awaited<ReturnType<typeof db.gadgets.add>>;

  it('each type gives the right JavaScript type', () => {
    expectTypeOf<Gadget['code']>().toEqualTypeOf<string>();
    expectTypeOf<Gadget['country']>().toEqualTypeOf<string | null>();
    expectTypeOf<Gadget['price']>().toEqualTypeOf<string | null>(); // decimal stays text, no precision lost
    expectTypeOf<Gadget['stock']>().toEqualTypeOf<number>();
    expectTypeOf<Gadget['weight']>().toEqualTypeOf<number | null>();
    expectTypeOf<Gadget['ratio']>().toEqualTypeOf<number | null>();
    expectTypeOf<Gadget['opensAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Gadget['seenAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Gadget['warranty']>().toEqualTypeOf<string | null>();
    expectTypeOf<Gadget['photo']>().toEqualTypeOf<Buffer | null>();
    expectTypeOf<Gadget['ip']>().toEqualTypeOf<string | null>();
  });

  it('a list field is a list, and an enum is narrowed to its values', () => {
    expectTypeOf<Gadget['tags']>().toEqualTypeOf<string[] | null>();
    expectTypeOf<Gadget['scores']>().toEqualTypeOf<number[] | null>();
    expectTypeOf<Gadget['status']>().toEqualTypeOf<'draft' | 'live' | 'retired'>();
  });

  it('add() only needs the fields without a default', () => {
    type NewGadget = Parameters<typeof db.gadgets.add>[0];
    expectTypeOf<{ code: string }>().toMatchTypeOf<NewGadget>(); // stock and status have defaults, id is auto
    expectTypeOf<{}>().not.toMatchTypeOf<NewGadget>();
    expectTypeOf<NewGadget['status']>().toEqualTypeOf<'draft' | 'live' | 'retired' | undefined>();
  });

  it('wrong values, wrong operations and wrong calculations do not compile', () => {
    const never = () => {
      // @ts-expect-error not one of the enum values
      db.gadgets.add({ code: 'a', status: 'banana' });
      // @ts-expect-error a list field wants a list
      db.gadgets.add({ code: 'a', tags: 'x' });
      // @ts-expect-error numbers do not go into a text list
      db.gadgets.add({ code: 'a', tags: [1] });
      // @ts-expect-error bytea wants a Buffer
      db.gadgets.add({ code: 'a', photo: 'abc' });
      // @ts-expect-error sum and avg do not work on floats (the result would not be exact)
      db.gadgets.aggregate({ compute: { n: ['sum', 'weight'] } });
      // @ts-expect-error cannot add to a list
      db.gadgets.change({ everything: true, set: { tags: { increment: 1 } } });
      // @ts-expect-error cannot add to text
      db.gadgets.change({ everything: true, set: { code: { increment: 1 } } });

      // These compile:
      db.gadgets.add({ code: 'a', tags: ['x'], photo: Buffer.from([1]), status: 'live', weight: 1.5 });
      db.gadgets.change({ everything: true, set: { weight: { increment: 0.5 }, stock: { decrement: 1 } } });
      db.gadgets.list({ where: [['tags', 'contains', ['x']], ['status', 'in', ['live']]] });
    };
    expect(never).toBeTypeOf('function');
  });

  it('aggregates keep the right types', () => {
    const check = async () => {
      const rows = await db.gadgets.aggregate({
        groupBy: ['status'],
        compute: { stockTotal: ['sum', 'stock'], heaviest: ['max', 'weight'], first: ['min', 'opensAt'] },
      });
      expectTypeOf(rows[0]).toEqualTypeOf<{
        status: 'draft' | 'live' | 'retired';
        stockTotal: string | null;
        heaviest: number | null;
        first: string | null;
      }>();
    };
    expect(check).toBeTypeOf('function');
  });
});
