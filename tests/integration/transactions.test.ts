import { describe, expect, it } from 'vitest';
import { QueryError, UniqueError } from '../../src/index.js';
import { db, log, useDatabase } from './helpers.js';

useDatabase();

describe('transactions', () => {
  it('commits when the function finishes', async () => {
    await db.transaction(async (t) => {
      const u = await t.users.add({ email: 'b@x.com', name: 'Bo' });
      await t.posts.add({ userId: u.id, title: 'Hello' });
    });
    const sqls = log.map((l) => l.sql); // look at the log before count() adds to it
    expect(await db.users.count()).toBe(1);
    expect(await db.posts.count()).toBe(1);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls.at(-1)).toBe('COMMIT');
  });

  it('returns the value of the function', async () => {
    const id = await db.transaction(async (t) => (await t.users.add({ email: 'b@x.com', name: 'Bo' })).id);
    expect(await db.users.get(id)).not.toBeNull();
  });

  it('rolls back when the function throws, and rethrows the same error', async () => {
    const boom = new Error('boom');
    await expect(
      db.transaction(async (t) => {
        await t.users.add({ email: 'b@x.com', name: 'Bo' });
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await db.users.count()).toBe(0);
  });

  it('rolls back everything when a database error happens', async () => {
    await db.users.add({ email: 'taken@x.com', name: 'First' });
    await expect(
      db.transaction(async (t) => {
        await t.users.add({ email: 'new@x.com', name: 'New' });
        await t.users.add({ email: 'taken@x.com', name: 'Dup' });
      }),
    ).rejects.toBeInstanceOf(UniqueError);
    expect(await db.users.count()).toBe(1);
  });

  it('nested transactions use savepoints: the inner one can roll back alone', async () => {
    await db.transaction(async (t) => {
      await t.users.add({ email: 'outer@x.com', name: 'Outer' });
      await expect(
        t.transaction(async (inner) => {
          await inner.users.add({ email: 'inner@x.com', name: 'Inner' });
          throw new Error('inner failed');
        }),
      ).rejects.toThrow('inner failed');
      await t.users.add({ email: 'after@x.com', name: 'After' });
    });
    const emails = (await db.users.list({ sort: ['email', 'asc'] })).map((u) => u.email);
    expect(emails).toEqual(['after@x.com', 'outer@x.com']);
    expect(log.some((l) => l.sql.startsWith('SAVEPOINT'))).toBe(true);
    expect(log.some((l) => l.sql.startsWith('ROLLBACK TO SAVEPOINT'))).toBe(true);
  });

  it('a savepoint lets you recover from a database error and carry on', async () => {
    await db.transaction(async (t) => {
      await t.users.add({ email: 'a@x.com', name: 'A' });
      await expect(t.transaction((inner) => inner.users.add({ email: 'a@x.com', name: 'Dup' }))).rejects.toBeInstanceOf(UniqueError);
      await t.users.add({ email: 'b@x.com', name: 'B' }); // the outer transaction still works
    });
    expect(await db.users.count()).toBe(2);
  });

  it('a caught database error without a savepoint makes the transaction fail, not silently save nothing', async () => {
    await expect(
      db.transaction(async (t) => {
        await t.users.add({ email: 'a@x.com', name: 'A' });
        await t.users.add({ email: 'a@x.com', name: 'Dup' }).catch(() => {});
      }),
    ).rejects.toThrow(QueryError);
    expect(await db.users.count()).toBe(0);
  });

  it('the same applies when the error is caught inside a nested transaction', async () => {
    await db.transaction(async (t) => {
      await t.users.add({ email: 'a@x.com', name: 'A' });
      await expect(
        t.transaction(async (inner) => {
          await inner.users.add({ email: 'a@x.com', name: 'Dup' }).catch(() => {});
        }),
      ).rejects.toThrow(QueryError);
    });
    expect(await db.users.count()).toBe(1);
  });

  it('a successful nested transaction is kept, and a later outer failure removes it', async () => {
    await expect(
      db.transaction(async (t) => {
        await t.transaction((inner) => inner.users.add({ email: 'a@x.com', name: 'A' }));
        throw new Error('outer failed');
      }),
    ).rejects.toThrow('outer failed');
    expect(await db.users.count()).toBe(0);
  });
});
