import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/index.js';
import { MISSING_ID, db, log, useDatabase } from './helpers.js';

useDatabase();

describe('add / addMany / get', () => {
  it('add returns the saved record with generated values', async () => {
    const asha = await db.users.add({ email: 'asha@x.com', name: 'Asha' });
    expect(asha.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(asha).toMatchObject({ email: 'asha@x.com', name: 'Asha', age: null, isActive: true });
    expect(asha.createdAt).toBeInstanceOf(Date);
  });

  it('addMany saves many records with one INSERT', async () => {
    const saved = await db.users.addMany([
      { email: 'a@x.com', name: 'A', age: 1 },
      { email: 'b@x.com', name: 'B' },
    ]);
    expect(saved.map((u) => u.email)).toEqual(['a@x.com', 'b@x.com']);
    expect(saved[1].age).toBeNull();
    expect(log).toHaveLength(1);
  });

  it('addMany([]) throws a clear error', async () => {
    await expect(db.users.addMany([])).rejects.toThrow(/at least one record/);
    expect(log).toHaveLength(0);
  });

  it('get finds one record or returns null', async () => {
    const asha = await db.users.add({ email: 'asha@x.com', name: 'Asha' });
    expect(await db.users.get(asha.id)).toEqual(asha);
    expect(await db.users.get(MISSING_ID)).toBeNull();
    await expect(db.users.get(undefined as never)).rejects.toThrow(ValidationError);
  });

  it('stores unusual types and a column override', async () => {
    const note = await db.notes.add({
      title: 'T',
      summary: 'S',
      data: [1, { a: 2 }], // a JSON array
      price: '12.50',
      views: '9007199254740993', // bigint is a string, so nothing is rounded
      day: '2024-02-29',
      shortCode: 'abc',
    });
    expect(note).toMatchObject({ data: [1, { a: 2 }], price: '12.50', views: '9007199254740993', day: '2024-02-29', shortCode: 'abc' });
    expect(await db.notes.get(note.id)).toEqual(note);
    const raw = await db.sql('SELECT code FROM notes WHERE id = $1', [note.id]);
    expect(raw.rows[0].code).toBe('abc');
  });
});

describe('requiredOnCreate', () => {
  it('rejects a missing field before touching the database', async () => {
    await expect(db.notes.add({ title: 'T' } as never)).rejects.toThrow(/requiredOnCreate/);
    await expect(db.notes.add({ title: 'T', summary: null } as never)).rejects.toBeInstanceOf(ValidationError);
    await expect(db.notes.addMany([{ title: 'ok', summary: 's' }, { title: 'bad' } as never])).rejects.toThrow(/record 2/);
    expect(log).toHaveLength(0);
    expect(await db.notes.count()).toBe(0);
  });

  it('keeps the column nullable in the database', async () => {
    // SafeORM refuses the record, but the database itself would accept a NULL (this protects old rows).
    await db.sql('INSERT INTO notes (title) VALUES ($1)', ['old row']);
    const old = await db.notes.first({ where: { title: 'old row' } });
    expect(old?.summary).toBeNull();
  });
});
