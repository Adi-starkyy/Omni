// Shows the two sides of a migration: what the code says, and what the database says.
// Run it with `npm run db:up` and then `npx tsx examples/model-demo.ts`.
import { connect, defineTable } from '../src/index.js';
import { modelFromTables } from '../src/migrate/from-tables.js';
import { introspect } from '../src/migrate/introspect.js';

const users = defineTable({
  name: 'demo_users',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    email: { type: 'text', required: true, unique: true },
    age: { type: 'integer' },
    createdAt: { type: 'timestamp', required: true, auto: true },
  },
});

const url = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:15433/safeorm_test';
const db = connect(url, { users });

const show = (title: string, value: unknown) => console.log(`\n--- ${title}\n${JSON.stringify(value, null, 2)}`);

try {
  show('1. What the code says (modelFromTables)', modelFromTables([users]).tables[0]);

  await db.dropTables();
  await db.createTables();
  const live = await introspect(db.sql);
  show('2. What the database says after createTables() (introspect)', live.tables.find((t) => t.name === 'demo_users'));

  // A table SafeORM did not create, with defaults PostgreSQL rewrites.
  await db.sql('DROP TABLE IF EXISTS demo_hand_made');
  await db.sql(`CREATE TABLE demo_hand_made (
    id serial PRIMARY KEY,
    qty integer NOT NULL DEFAULT -1,
    note text DEFAULT 'hi',
    meta jsonb DEFAULT '{"b": 2, "a": 1}'
  )`);
  const handMade = (await introspect(db.sql)).tables.find((t) => t.name === 'demo_hand_made');
  show('3. A table made by hand with raw SQL (defaults are cleaned up)', handMade);

  const same = JSON.stringify(modelFromTables([users]).tables[0].columns) === JSON.stringify(live.tables.find((t) => t.name === 'demo_users')?.columns);
  console.log(`\nCode and database describe demo_users' columns identically: ${same}`);
} finally {
  await db.sql('DROP TABLE IF EXISTS demo_hand_made');
  await db.dropTables();
  await db.close();
}
