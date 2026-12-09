import { describe, expect, it } from 'vitest';
import { ForeignKeyError, NotNullError, QueryError, SafeORMError, UniqueError } from '../../src/index.js';
import { MISSING_ID, db, useDatabase } from './helpers.js';

useDatabase();

describe('errors', () => {
  it('maps a duplicate to UniqueError', async () => {
    await db.users.add({ email: 'a@x.com', name: 'A' });
    const error = await db.users.add({ email: 'a@x.com', name: 'B' }).catch((e) => e);
    expect(error).toBeInstanceOf(UniqueError);
    expect(error).toBeInstanceOf(SafeORMError);
    expect(error.message).toBe('Cannot save to "users": another record already has the same value for "email".');
    expect(error.table).toBe('users');
    expect(error.fields).toEqual(['email']);
    expect(error.cause.code).toBe('23505');
  });

  it('maps a missing parent to ForeignKeyError, with the field name you wrote', async () => {
    const error = await db.posts.add({ userId: MISSING_ID, title: 'Orphan' }).catch((e) => e);
    expect(error).toBeInstanceOf(ForeignKeyError);
    expect(error.message).toBe('Cannot save to "posts": "userId" points to a record in "users" that does not exist.');
    expect(error.cause.code).toBe('23503');
  });

  it('maps deleting a record that is still in use to ForeignKeyError', async () => {
    const u = await db.users.add({ email: 'a@x.com', name: 'A' });
    await db.posts.add({ userId: u.id, title: 'P' });
    const error = await db.users.remove({ where: { id: u.id } }).catch((e) => e);
    expect(error).toBeInstanceOf(ForeignKeyError);
    expect(error.message).toBe('Cannot delete or change a record in "users": records in "posts" still refer to it.');
  });

  it('maps null in a NOT NULL column to NotNullError', async () => {
    const u = await db.users.add({ email: 'a@x.com', name: 'A' });
    // The types forbid this, so we cast. It shows the database error is still handled.
    const error = await db.users.change({ where: { id: u.id }, set: { name: null as never } }).catch((e) => e);
    expect(error).toBeInstanceOf(NotNullError);
    expect(error.message).toBe('Cannot save to "users": "name" cannot be empty (null).');
    expect(error.cause.code).toBe('23502');
  });

  it('wraps anything else in QueryError', async () => {
    const error = await db.sql('SELECT * FROM table_that_does_not_exist').catch((e) => e);
    expect(error).toBeInstanceOf(QueryError);
    expect(error.message).toContain('table_that_does_not_exist');
    expect(error.cause).toBeDefined();
  });
});
