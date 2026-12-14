import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/index.js';
import { db, log, seedUsers, useDatabase } from './helpers.js';

useDatabase();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function seedOrders() {
  return db.orders.addMany([
    { status: 'paid', total: '10.50', qty: 2 },
    { status: 'paid', total: '4.50', qty: 1 },
    { status: 'open', total: '3.00', qty: 5 },
  ]);
}

describe('between', () => {
  it('includes both ends and skips nulls', async () => {
    await seedUsers(); // ages 30, 17, 45 and null
    const found = await db.users.list({ where: [['age', 'between', [17, 30]]], sort: ['age', 'asc'] });
    expect(found.map((u) => u.name)).toEqual(['Bo', 'Asha']);
  });
});

describe('select and distinct', () => {
  it('returns only the chosen fields', async () => {
    await seedUsers();
    const rows = await db.users.list({ select: ['name', 'age'], sort: ['name', 'asc'] });
    expect(rows).toEqual([
      { name: 'Amir', age: 45 },
      { name: 'Asha', age: 30 },
      { name: 'Bo', age: 17 },
      { name: 'Cy', age: null },
    ]);
  });

  it('keeps the field name for a renamed column', async () => {
    await seedUsers();
    const [row] = await db.users.list({ select: ['createdAt'], take: 1 });
    expect(Object.keys(row)).toEqual(['createdAt']);
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it('works with first()', async () => {
    await seedUsers();
    expect(await db.users.first({ where: { name: 'Bo' }, select: ['email'] })).toEqual({ email: 'bo@x.com' });
    expect(await db.users.first({ where: { name: 'Nobody' }, select: ['email'] })).toBeNull();
  });

  it('cannot be mixed with with, and fails before any query runs', async () => {
    await expect(db.users.list({ select: ['id'], with: ['posts'] } as never)).rejects.toThrow(ValidationError);
    expect(log).toHaveLength(0);
  });

  it('distinct removes duplicates', async () => {
    await seedOrders();
    const statuses = await db.orders.list({ select: ['status'], distinct: true, sort: ['status', 'asc'] });
    expect(statuses).toEqual([{ status: 'open' }, { status: 'paid' }]);
    expect(await db.orders.list({ select: ['status'] })).toHaveLength(3);
  });
});

describe('lock', () => {
  it('sends FOR UPDATE', async () => {
    const [asha] = await seedUsers();
    log.length = 0;
    await db.transaction((t) => t.users.first({ where: { id: asha.id }, lock: 'update' }));
    expect(log.some((entry) => entry.sql.endsWith('FOR UPDATE'))).toBe(true);
  });

  it('makes other writers wait until the transaction ends', async () => {
    const [asha] = await seedUsers();
    let otherFinished = false;
    let other: Promise<void> | undefined;

    await db.transaction(async (t) => {
      await t.users.first({ where: { id: asha.id }, lock: 'update' });
      other = db.users.change({ where: { id: asha.id }, set: { name: 'Changed' } }).then(() => {
        otherFinished = true;
      });
      await wait(250);
      expect(otherFinished).toBe(false); // still waiting for our lock
    });

    await other;
    expect(otherFinished).toBe(true);
    expect((await db.users.get(asha.id))?.name).toBe('Changed');
  });
});

describe('aggregate', () => {
  it('calculates per group', async () => {
    await seedOrders();
    const rows = await db.orders.aggregate({
      groupBy: ['status'],
      compute: { orders: ['count'], revenue: ['sum', 'total'], biggest: ['max', 'total'], typicalQty: ['avg', 'qty'] },
      sort: ['status', 'asc'],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: 'open', orders: 1, revenue: '3.00', biggest: '3.00' });
    expect(rows[1]).toMatchObject({ status: 'paid', orders: 2, revenue: '15.00', biggest: '10.50' });
    expect(Number(rows[1].typicalQty)).toBe(1.5);
    expect(typeof rows[1].orders).toBe('number'); // count is a number, sums stay text
    expect(typeof rows[1].revenue).toBe('string');
  });

  it('sorts by a result and limits', async () => {
    await seedOrders();
    const [top] = await db.orders.aggregate({
      groupBy: ['status'],
      compute: { revenue: ['sum', 'total'] },
      sort: ['revenue', 'desc'],
      take: 1,
    });
    expect(top).toMatchObject({ status: 'paid', revenue: '15.00' });
  });

  it('respects where', async () => {
    await seedOrders();
    const rows = await db.orders.aggregate({ where: [['qty', '>=', 2]], compute: { n: ['count'], total: ['sum', 'total'] } });
    expect(rows).toEqual([{ n: 2, total: '13.50' }]);
  });

  it('gives one row of zero and null for an empty table', async () => {
    expect(await db.orders.aggregate({ compute: { n: ['count'], total: ['sum', 'total'], top: ['max', 'total'] } })).toEqual([
      { n: 0, total: null, top: null },
    ]);
  });

  it('counts only non-null values when given a field', async () => {
    await db.orders.addMany([
      { status: 'a', total: '1', placedOn: '2026-01-01' },
      { status: 'a', total: '1' },
    ]);
    expect(await db.orders.aggregate({ compute: { all: ['count'], dated: ['count', 'placedOn'] } })).toEqual([{ all: 2, dated: 1 }]);
  });

  it('can be explained without running', () => {
    expect(db.orders.explain('aggregate', { compute: { n: ['count'] } }).sql).toBe('SELECT COUNT(*) AS "n" FROM "orders"');
  });
});

describe('upsert', () => {
  it('inserts the first time and updates the second time', async () => {
    const first = await db.users.upsert({ email: 'a@x.com', name: 'Asha', age: 30 }, { on: ['email'] });
    const second = await db.users.upsert({ email: 'a@x.com', name: 'Asha B' }, { on: ['email'] });

    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Asha B');
    expect(second.age).toBe(30); // not given the second time, so left alone
    expect(await db.users.count()).toBe(1);
  });

  it('only overwrites the fields listed in update', async () => {
    await db.users.upsert({ email: 'a@x.com', name: 'Asha', age: 30 }, { on: ['email'] });
    const row = await db.users.upsert({ email: 'a@x.com', name: 'Other', age: 99 }, { on: ['email'], update: ['age'] });
    expect(row).toMatchObject({ name: 'Asha', age: 99 });
  });

  it('returns the existing row when nothing needs to change', async () => {
    const original = await db.users.upsert({ email: 'a@x.com', name: 'Asha' }, { on: ['email'] });
    const again = await db.users.upsert({ email: 'a@x.com', name: 'Ignored' }, { on: ['email'], update: ['email'] });
    expect(again).toEqual(original);
  });

  it('is safe when many run at once', async () => {
    await Promise.all(Array.from({ length: 8 }, (_, i) => db.users.upsert({ email: 'same@x.com', name: `Run ${i}` }, { on: ['email'] })));
    expect(await db.users.count({ where: { email: 'same@x.com' } })).toBe(1);
  });

  it('refuses fields that are not a unique rule, before asking the database', async () => {
    await expect(db.users.upsert({ email: 'a@x.com', name: 'A' }, { on: ['email', 'name'] })).rejects.toThrow(ValidationError);
    expect(log).toHaveLength(0);
  });
});

describe('increment and decrement', () => {
  it('changes the number in the database', async () => {
    const row = await db.bulk.add({ label: 'counter', n: 1 });
    expect((await db.bulk.change({ where: { id: row.id }, set: { n: { increment: 5 } } }))[0].n).toBe(6);
    expect((await db.bulk.change({ where: { id: row.id }, set: { n: { decrement: 2 } } }))[0].n).toBe(4);
  });

  it('loses no updates when many run at once', async () => {
    const row = await db.bulk.add({ label: 'counter', n: 0 });
    await Promise.all(Array.from({ length: 25 }, () => db.bulk.change({ where: { id: row.id }, set: { n: { increment: 1 } } })));
    expect((await db.bulk.get(row.id))?.n).toBe(25);
  });

  it('works on decimal fields with text amounts', async () => {
    const [order] = await db.orders.addMany([{ status: 'open', total: '10.00' }]);
    const [changed] = await db.orders.change({ where: { id: order.id }, set: { total: { increment: '2.50' }, status: 'paid' } });
    expect(changed).toMatchObject({ total: '12.50', status: 'paid' });
  });

  it('leaves null as null (null + 1 is null in SQL)', async () => {
    const [, , , cy] = await seedUsers();
    const [changed] = await db.users.change({ where: { id: cy.id }, set: { age: { increment: 1 } } });
    expect(changed.age).toBeNull();
  });
});
