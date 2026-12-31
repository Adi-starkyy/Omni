import { describe, expect, it } from 'vitest';
import { introspect } from '../../src/migrate/introspect.js';
import { modelFromTables } from '../../src/migrate/from-tables.js';
import { connect, defineTable } from '../../src/index.js';
import { gadgets } from '../fixtures/tables.js';
import { db, URL, useDatabase } from './helpers.js';

useDatabase();

describe('the newer field types, against PostgreSQL', () => {
  it('stores and returns every type', async () => {
    const photo = Buffer.from([1, 2, 3, 255]);
    const added = await db.gadgets.add({
      code: 'G-1',
      country: 'IN',
      price: '12.50',
      stock: 7,
      weight: 1.5,
      ratio: 0.25,
      opensAt: '09:30:00',
      seenAt: '2024-05-01 10:00:00',
      warranty: '1 year 2 mons',
      photo,
      ip: '192.168.1.10',
      tags: ['a', 'b c', 'q"x'],
      scores: [1, 2, 3],
    });

    const row = await db.gadgets.get(added.id);
    expect(row).toMatchObject({
      code: 'G-1',
      country: 'IN',
      price: '12.50',
      stock: 7,
      weight: 1.5,
      ratio: 0.25,
      opensAt: '09:30:00',
      seenAt: '2024-05-01 10:00:00',
      ip: '192.168.1.10',
      tags: ['a', 'b c', 'q"x'],
      scores: [1, 2, 3],
      status: 'draft',
    });
    expect(Buffer.isBuffer(row?.photo)).toBe(true);
    expect(row?.photo?.equals(photo)).toBe(true);
    expect(typeof row?.warranty).toBe('string');
  });

  it('pads a fixed-length text field and refuses a value that is too long', async () => {
    const short = await db.gadgets.add({ code: 'G-2', country: 'I' });
    expect((await db.gadgets.get(short.id))?.country?.trimEnd()).toBe('I');
    await expect(db.gadgets.add({ code: 'way-too-long-code' })).rejects.toThrow();
  });

  it('rounds to the scale of a decimal', async () => {
    const row = await db.gadgets.add({ code: 'G-3', price: '1.005' });
    expect(['1.00', '1.01']).toContain(row.price);
  });

  it('keeps every digit of a list of decimals', async () => {
    const exact = defineTable({
      name: 'exact_lists',
      fields: { id: { type: 'integer', primary: true, auto: true }, amounts: { type: 'decimal', array: true } },
    });
    const own = connect(URL, { exact });
    try {
      await own.createTables();
      const amounts = ['12345678901234567.89', '0.10', '-5'];
      const added = await own.exact.add({ amounts });
      expect(added.amounts).toEqual(amounts);
      expect((await own.exact.get(added.id))?.amounts).toEqual(amounts);
      expect((await own.sql(`SELECT ARRAY[1.50, NULL]::numeric[] AS list`)).rows[0].list).toEqual(['1.50', null]);
    } finally {
      await own.dropTables();
      await own.close();
    }
  });

  it('can change a list of numbers', async () => {
    const g = await db.gadgets.add({ code: 'S-1', scores: [1, 2] });
    const [changed] = await db.gadgets.change({ where: { id: g.id }, set: { scores: [3, 4, 5] } });
    expect(changed.scores).toEqual([3, 4, 5]);
  });

  it('refuses a value outside the smallint range', async () => {
    await expect(db.gadgets.add({ code: 'G-4', stock: 40000 })).rejects.toThrow();
  });

  it('keeps an enum to its values', async () => {
    const row = await db.gadgets.add({ code: 'G-5', status: 'live' });
    expect(row.status).toBe('live');
    await expect(db.gadgets.add({ code: 'G-6', status: 'banana' as never })).rejects.toThrow();
    expect(await db.gadgets.count({ where: { status: 'live' } })).toBe(1);
  });

  it('finds rows by list contents', async () => {
    await db.gadgets.add({ code: 'L-1', tags: ['red', 'big'] });
    await db.gadgets.add({ code: 'L-2', tags: ['red'] });
    await db.gadgets.add({ code: 'L-3', tags: ['blue'] });

    const all = await db.gadgets.list({ where: [['tags', 'contains', ['red', 'big']]] });
    expect(all.map((r) => r.code)).toEqual(['L-1']);

    const any = await db.gadgets.list({ where: [['tags', 'overlaps', ['big', 'blue']]], sort: ['code', 'asc'] });
    expect(any.map((r) => r.code)).toEqual(['L-1', 'L-3']);

    const exact = await db.gadgets.list({ where: { tags: ['red'] } });
    expect(exact.map((r) => r.code)).toEqual(['L-2']);
  });

  it('adds to smallint and real fields, and calculates', async () => {
    const g = await db.gadgets.add({ code: 'N-1', stock: 5, weight: 1 });
    await db.gadgets.change({ where: { id: g.id }, set: { stock: { increment: 3 }, weight: { increment: 0.5 } } });
    expect(await db.gadgets.get(g.id)).toMatchObject({ stock: 8, weight: 1.5 });

    const [total] = await db.gadgets.aggregate({ compute: { stock: ['sum', 'stock'], heaviest: ['max', 'weight'] } });
    expect(total).toEqual({ stock: '8', heaviest: 1.5 });
  });

  it('applies the min rule of a smallint', async () => {
    await expect(db.gadgets.add({ code: 'N-2', stock: -1 })).rejects.toThrow();
  });

  it('round trips: the schema read from the database matches the one from code', async () => {
    const want = modelFromTables([gadgets]).tables[0];
    const have = (await introspect(db.sql)).tables.find((t) => t.name === 'gadgets');
    expect(have?.columns).toEqual(want.columns);
  });
});
