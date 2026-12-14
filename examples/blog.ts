// A small blog: run it with `npm run db:up` and then `npm run example`.
// (In your own project, import from '@adi-starkyy/omniorm' instead of '../src/index.js'.)
import { connect, defineTable, UniqueError } from '../src/index.js';

const users = defineTable({
  name: 'users',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    email: { type: 'text', required: true, unique: true },
    name: { type: 'text', required: true },
    age: { type: 'integer' },
    isActive: { type: 'boolean', required: true, default: true },
    createdAt: { type: 'timestamp', required: true, auto: true },
  },
  hasMany: {
    posts: { table: 'posts', key: 'userId' },
  },
});

const posts = defineTable({
  name: 'posts',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    userId: { type: 'uuid', required: true, refersTo: 'users.id' },
    title: { type: 'text', required: true },
    body: { type: 'text' },
  },
  belongsTo: {
    author: { table: 'users', key: 'userId' },
  },
});

const url = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:15433/safeorm_test';

// `log` prints every statement with its parameters, so you can see that values are never inside the SQL.
const db = connect(url, { users, posts }, { log: (sql, params) => console.log('SQL:', sql, '\n    ', params) });

try {
  // Start from a clean slate. (createTables/dropTables are for demos and tests only.)
  await db.dropTables();
  await db.createTables();

  console.log('\n--- add users and posts');
  const asha = await db.users.add({ email: 'asha@x.com', name: 'Asha', age: 31 });
  const [bo] = await db.users.addMany([
    { email: 'bo@x.com', name: 'Bo', age: 17 },
    { email: 'cy@x.com', name: 'Cy' },
  ]);
  await db.posts.addMany([
    { userId: asha.id, title: 'Hello world', body: 'My first post' },
    { userId: asha.id, title: 'Second post' },
    { userId: bo.id, title: 'Bo was here' },
  ]);

  console.log('\n--- list with a filter');
  const adults = await db.users.list({ where: [['age', '>=', 18]], sort: ['name', 'asc'] });
  console.log(adults.map((u) => `${u.name} (${u.age})`));

  console.log('\n--- load related records (two queries, however many users there are)');
  const withPosts = await db.users.list({ with: ['posts'], sort: ['name', 'asc'] });
  for (const user of withPosts) console.log(user.name, '->', user.posts.map((p) => p.title));

  const firstPost = await db.posts.first({ where: { title: 'Bo was here' }, with: ['author'] });
  console.log('Author of "Bo was here":', firstPost?.author?.name);

  console.log('\n--- a transaction (all or nothing)');
  await db.transaction(async (t) => {
    const dee = await t.users.add({ email: 'dee@x.com', name: 'Dee' });
    await t.posts.add({ userId: dee.id, title: 'Written in a transaction' });
  });

  console.log('\n--- a transaction that fails is rolled back');
  try {
    await db.transaction(async (t) => {
      await t.users.add({ email: 'eve@x.com', name: 'Eve' });
      await t.users.add({ email: 'asha@x.com', name: 'Copycat' }); // email already used
    });
  } catch (error) {
    if (error instanceof UniqueError) console.log('Caught:', error.message);
    else throw error;
  }
  console.log('Is Eve saved?', (await db.users.first({ where: { email: 'eve@x.com' } })) !== null);

  console.log('\n--- explain shows SQL without running it');
  console.log(db.users.explain('list', { where: [['age', '>', 18]], take: 5 }));

  console.log('\n--- the safety guard');
  try {
    // @ts-expect-error TypeScript also refuses this: remove needs `where` or `everything: true`
    await db.users.remove({});
  } catch (error) {
    console.log('Refused:', (error as Error).message);
  }

  await db.dropTables();
} finally {
  await db.close();
}
