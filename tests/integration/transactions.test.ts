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

  describe('nested transactions started at the same time', () => {
    const later = () => new Promise((resolve) => setTimeout(resolve, 30));
    const emails = async () => (await db.users.list({ sort: ['email', 'asc'] })).map((u) => u.email);
    const person = (email: string) => ({ email, name: 'N' });

    it('a failing one does not undo the one beside it', async () => {
      await db.transaction(async (t) => {
        const results = await Promise.allSettled([
          t.transaction(async (a) => {
            await a.users.add(person('a@x.com'));
            await later();
            throw new Error('a failed');
          }),
          t.transaction((b) => b.users.add(person('b@x.com'))),
        ]);
        expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
      });
      expect(await emails()).toEqual(['b@x.com']);
    });

    it('a later failure keeps the earlier success', async () => {
      await db.transaction(async (t) => {
        await Promise.allSettled([
          t.transaction((a) => a.users.add(person('a@x.com'))),
          t.transaction(async (b) => {
            await b.users.add(person('b@x.com'));
            await later();
            throw new Error('b failed');
          }),
        ]);
      });
      expect(await emails()).toEqual(['a@x.com']);
    });

    it('both succeed', async () => {
      await db.transaction(async (t) => {
        await Promise.all([
          t.transaction((a) => a.users.add(person('a@x.com'))),
          t.transaction(async (b) => {
            await later();
            await b.users.add(person('b@x.com'));
          }),
        ]);
      });
      expect(await emails()).toEqual(['a@x.com', 'b@x.com']);
    });

    it('a plain query beside a failing nested transaction is kept', async () => {
      await db.transaction(async (t) => {
        await Promise.allSettled([
          t.transaction(async (a) => {
            await later();
            throw new Error('a failed');
          }),
          t.users.add(person('plain@x.com')),
        ]);
      });
      expect(await emails()).toEqual(['plain@x.com']);
    });

    it('using the outer object inside a nested transaction throws instead of hanging', async () => {
      await db.transaction(async (t) => {
        await expect(t.transaction(() => t.users.add(person('a@x.com')))).rejects.toThrow(/use the object it gives you/);
        await expect(t.transaction(() => t.transaction(async () => {}))).rejects.toThrow(/use the object it gives you/);
        await t.users.add(person('after@x.com'));
      });
      expect(await emails()).toEqual(['after@x.com']);
    });

    it('work still waiting when the transaction fails is rolled back too', async () => {
      let late: Promise<unknown> = Promise.resolve();
      await expect(
        db.transaction(async (t) => {
          late = t.transaction(async (a) => {
            await later();
            await a.users.add(person('late@x.com'));
          });
          throw new Error('outer failed');
        }),
      ).rejects.toThrow('outer failed');
      await late;
      expect(await emails()).toEqual([]);
    });

    it('a transaction object cannot be used after it has finished', async () => {
      const kept = await db.transaction(async (t) => ({ t }));
      await expect(kept.t.users.add(person('a@x.com'))).rejects.toThrow(/already finished/);
    });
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
