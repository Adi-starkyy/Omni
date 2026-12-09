import { describe, expect, it } from 'vitest';
import { db, log, seedUsers, useDatabase } from './helpers.js';

useDatabase();

describe('list / first / count', () => {
  it('filters with the long form', async () => {
    await seedUsers();
    const adults = await db.users.list({ where: [['age', '>=', 18], ['name', 'like', 'A%']], sort: ['name', 'asc'] });
    expect(adults.map((u) => u.name)).toEqual(['Amir', 'Asha']);
  });

  it('filters with the short form, including null', async () => {
    await seedUsers();
    expect((await db.users.list({ where: { isActive: false } })).map((u) => u.name)).toEqual(['Amir']);
    expect((await db.users.list({ where: { age: null } })).map((u) => u.name)).toEqual(['Cy']);
    expect(await db.users.list({ where: [['age', '!=', null]] })).toHaveLength(3);
  });

  it('supports every operator', async () => {
    await seedUsers();
    const names = async (where: Parameters<typeof db.users.list>[0] extends infer O ? O extends { where?: infer W } ? W : never : never) =>
      (await db.users.list({ where, sort: ['name', 'asc'] })).map((u) => u.name);

    expect(await names([['age', '=', 30]])).toEqual(['Asha']);
    expect(await names([['age', '!=', 30]])).toEqual(['Amir', 'Bo']); // null rows never match <>
    expect(await names([['age', '<', 30]])).toEqual(['Bo']);
    expect(await names([['age', '<=', 30]])).toEqual(['Asha', 'Bo']);
    expect(await names([['age', '>', 30]])).toEqual(['Amir']);
    expect(await names([['age', '>=', 30]])).toEqual(['Amir', 'Asha']);
    expect(await names([['name', 'like', 'a%']])).toEqual([]);
    expect(await names([['name', 'ilike', 'a%']])).toEqual(['Amir', 'Asha']);
    expect(await names([['name', 'in', ['Bo', 'Cy', 'Nobody']]])).toEqual(['Bo', 'Cy']);
    expect(await names([['name', 'not in', ['Bo', 'Cy']]])).toEqual(['Amir', 'Asha']);
    expect(await names([['name', 'in', []]])).toEqual([]);
    expect(await names([['name', 'not in', []]])).toEqual(['Amir', 'Asha', 'Bo', 'Cy']);
  });

  it('supports OR', async () => {
    await seedUsers();
    const found = await db.users.list({
      where: { or: [{ name: 'Bo' }, [['age', '>', 40]]] },
      sort: ['name', 'asc'],
    });
    expect(found.map((u) => u.name)).toEqual(['Amir', 'Bo']);
  });

  it('sorts, takes and skips', async () => {
    await seedUsers();
    const oldestFirst = await db.users.list({ where: [['age', '!=', null]], sort: ['age', 'desc'] });
    expect(oldestFirst.map((u) => u.age)).toEqual([45, 30, 17]);

    const page = await db.users.list({ where: [['age', '!=', null]], sort: ['age', 'asc'], take: 1, skip: 1 });
    expect(page.map((u) => u.age)).toEqual([30]);

    const two = await db.users.list({ sort: [['isActive', 'asc'], ['name', 'desc']] });
    expect(two.map((u) => u.name)).toEqual(['Amir', 'Cy', 'Bo', 'Asha']);
  });

  it('first returns one record or null', async () => {
    await seedUsers();
    expect((await db.users.first({ where: { email: 'bo@x.com' } }))?.name).toBe('Bo');
    expect((await db.users.first({ sort: ['age', 'desc'], where: [['age', '!=', null]] }))?.name).toBe('Amir');
    expect(await db.users.first({ where: { email: 'nobody@x.com' } })).toBeNull();
  });

  it('count counts, with and without where', async () => {
    await seedUsers();
    expect(await db.users.count()).toBe(4);
    expect(await db.users.count({ where: { isActive: true } })).toBe(3);
    expect(await db.users.count({ where: [['age', '>', 100]] })).toBe(0);
  });

  it('explain shows the SQL without running it', async () => {
    const built = db.users.explain('list', { where: [['age', '>', 18]], take: 5 });
    expect(built.sql).toContain('WHERE "age" > $1 LIMIT $2');
    expect(built.params).toEqual([18, 5]);
    expect(db.users.explain('remove', { everything: true }).sql).toBe('DELETE FROM "users"');
    expect(log).toHaveLength(0);
  });

  it('raw sql uses bound parameters', async () => {
    await seedUsers();
    const result = await db.sql('SELECT name FROM users WHERE age > $1 ORDER BY name', [20]);
    expect(result.rows.map((r) => r.name)).toEqual(['Amir', 'Asha']);
  });

  it('a hostile string is just data', async () => {
    const evil = "Robert'); DROP TABLE users; --";
    const saved = await db.users.add({ email: 'evil@x.com', name: evil });
    expect(saved.name).toBe(evil);
    expect((await db.users.list({ where: { name: evil } })).length).toBe(1);
    expect(await db.users.count()).toBe(1); // the table still exists
    for (const entry of log) expect(entry.sql).not.toContain('DROP');
  });
});
