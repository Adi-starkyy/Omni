// Shared setup for the integration tests (they need `npm run db:up`).
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { connect } from '../../src/index.js';
import { allTables } from '../fixtures/tables.js';

export const URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:15433/safeorm_test';

// Every statement that runs is recorded here, so tests can count queries.
export const log: { sql: string; params: unknown[] }[] = [];
export const db = connect(URL, allTables, { log: (sql, params) => log.push({ sql, params }) });

export const MISSING_ID = '00000000-0000-0000-0000-000000000000';

/** Call once at the top of a test file: fresh tables before it, empty tables before each test. */
export function useDatabase(): void {
  beforeAll(async () => {
    await db.dropTables();
    await db.createTables();
  });

  beforeEach(async () => {
    await db.gadgets.remove({ everything: true });
    await db.memberNotes.remove({ everything: true });
    await db.teamMembers.remove({ everything: true });
    await db.posts.remove({ everything: true });
    await db.users.remove({ everything: true });
    await db.notes.remove({ everything: true });
    await db.bulk.remove({ everything: true });
    await db.members.remove({ everything: true });
    await db.teams.remove({ everything: true });
    await db.orders.remove({ everything: true });
    log.length = 0;
  });

  afterAll(async () => {
    await db.dropTables();
    await db.close();
  });
}

/** A few users with known ages (Cy's age is null). */
export async function seedUsers() {
  return db.users.addMany([
    { email: 'asha@x.com', name: 'Asha', age: 30 },
    { email: 'bo@x.com', name: 'Bo', age: 17 },
    { email: 'amir@x.com', name: 'Amir', age: 45, isActive: false },
    { email: 'cy@x.com', name: 'Cy' },
  ]);
}
