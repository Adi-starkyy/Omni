import { describe, expect, it } from 'vitest';
import { db, useDatabase } from './helpers.js';

useDatabase();   // fresh tables before the file, empty tables before each test

describe('my tests', () => {
  it('saves a user and reads it back', async () => {
    const saved = await db.users.add({ email: 'bhowmik.adrijo@gmail.com', name: 'Adrijo', age: 21 });

    const found = await db.users.get(saved.id);

    expect(found?.name).toBe('Adrijo');
    expect(found?.age).toBe(21);
    expect(found?.email).toBe('bhowmik.adrijo@gmail.com');

    const all = await db.users.list();
    console.log(all);
  });

  it('refuses a duplicate email', async () => {
    await db.users.add({ email: 'a@x.com', name: 'A' });

    await expect(db.users.add({ email: 'a@x.com', name: 'B' })).rejects.toThrow('already has the same value');
  });
});


