import { describe, expect, it } from 'vitest';
import { UnsafeOperationError } from '../../src/index.js';
import { db, log, seedUsers, useDatabase } from './helpers.js';

useDatabase();

describe('change / remove and the unsafe-operation guard', () => {
  it('change returns the updated records', async () => {
    const [asha] = await seedUsers();
    const changed = await db.users.change({ where: { id: asha.id }, set: { name: 'Asha K', age: null } });
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ id: asha.id, name: 'Asha K', age: null });
    expect((await db.users.get(asha.id))?.name).toBe('Asha K');
  });

  it('change can match many records', async () => {
    await seedUsers();
    const changed = await db.users.change({ where: [['age', '>=', 18]], set: { isActive: false } });
    expect(changed).toHaveLength(2);
    expect(await db.users.count({ where: { isActive: false } })).toBe(2);
  });

  it('remove returns how many were removed', async () => {
    const [asha] = await seedUsers();
    expect(await db.users.remove({ where: { id: asha.id } })).toBe(1);
    expect(await db.users.remove({ where: { id: asha.id } })).toBe(0);
    expect(await db.users.count()).toBe(3);
  });

  it('refuses change and remove with no condition', async () => {
    await seedUsers();
    log.length = 0;
    for (const where of [undefined, {}, [], { or: [] }]) {
      await expect(db.users.remove({ where } as never)).rejects.toBeInstanceOf(UnsafeOperationError);
      await expect(db.users.change({ where, set: { name: 'x' } } as never)).rejects.toBeInstanceOf(UnsafeOperationError);
    }
    expect(log).toHaveLength(0); // refused before any SQL was sent
    expect(await db.users.count()).toBe(4);
    expect(await db.users.count({ where: { name: 'x' } })).toBe(0);
  });

  it('everything: true is the explicit way to touch every row', async () => {
    await seedUsers();
    expect(await db.users.change({ everything: true, set: { age: 1 } })).toHaveLength(4);
    expect(await db.users.remove({ everything: true })).toBe(4);
    expect(await db.users.count()).toBe(0);
  });
});
