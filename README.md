# OmniORM

[![npm](https://img.shields.io/npm/v/@adi-starkyy/omniorm)](https://www.npmjs.com/package/@adi-starkyy/omniorm)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A small, type-safe PostgreSQL ORM for TypeScript, with one runtime dependency (`pg`).

> **Early stage (0.x).** Expect bugs and breaking changes. Test carefully before trusting it with data you cannot lose.

- **No code generation.** Types come straight from your table definitions.
- **Safe by default.** Values are always bound parameters. Changing or removing every row has to be asked for.
- **Plain-object tables.** A table is ordinary data, so other tools can read it.

## Contents

[Install](#install) · [Quick start](#quick-start) · [Tables](#tables) · [Queries](#queries) · [Relations](#relations) · [Transactions](#transactions) · [Errors](#errors) · [Migrations](#migrations) · [Reading a database](#reading-a-database) · [Roadmap](#roadmap) · [Contributing](#contributing)

## Install

```bash
npm install @adi-starkyy/omniorm
```

Needs Node 20 or later and PostgreSQL. The package is ES modules only.

## Quick start

```ts
import { connect, defineTable } from '@adi-starkyy/omniorm';

const users = defineTable({
  name: 'users',
  fields: {
    id:        { type: 'uuid',      primary: true, auto: true },
    email:     { type: 'text',      required: true, unique: true },
    name:      { type: 'text',      required: true },
    age:       { type: 'integer' },
    createdAt: { type: 'timestamp', required: true, auto: true },
  },
  hasMany: { posts: { table: 'posts', key: 'userId' } },
});

const posts = defineTable({
  name: 'posts',
  fields: {
    id:     { type: 'uuid', primary: true, auto: true },
    userId: { type: 'uuid', required: true, refersTo: 'users.id', onDelete: 'cascade' },
    title:  { type: 'text', required: true },
  },
  belongsTo: { author: { table: 'users', key: 'userId' } },
});

const db = connect(process.env.DATABASE_URL!, { users, posts });
await db.createTables(); // for trying it out, not for real schema changes

const asha = await db.users.add({ email: 'asha@example.com', name: 'Asha', age: 30 });
await db.posts.add({ userId: asha.id, title: 'Hello' });

const adults = await db.users.list({
  where: [['age', '>=', 18]],
  sort: ['name', 'asc'],
  with: ['posts'],
});
console.log(adults[0].posts[0].title); // fully typed

await db.close();
```

## Tables

`defineTable` checks the definition and keeps its exact type.

### Field types

| type | JavaScript | PostgreSQL |
| --- | --- | --- |
| `text` | `string` | `TEXT`, or `VARCHAR(n)` / `CHAR(n)` |
| `integer`, `smallint` | `number` | `INTEGER`, `SMALLINT` |
| `bigint` | `string` | `BIGINT` |
| `decimal` | `string` | `NUMERIC` or `NUMERIC(p, s)` |
| `real`, `double` | `number` | `REAL`, `DOUBLE PRECISION` |
| `boolean` | `boolean` | `BOOLEAN` |
| `uuid` | `string` | `UUID` |
| `timestamp` | `Date` | `TIMESTAMPTZ` |
| `datetime` | `string` | `TIMESTAMP` (no time zone) |
| `date`, `time`, `interval` | `string` | `DATE`, `TIME`, `INTERVAL` |
| `json` | any JSON value | `JSONB` |
| `bytea` | `Buffer` | `BYTEA` |
| `inet` | `string` | `INET` |
| `enum` | one of its `values` | a PostgreSQL enum type |

`bigint` and `decimal` are strings so no digits are lost.

### Field settings

| setting | meaning |
| --- | --- |
| `primary`, `required`, `unique` | the usual rules |
| `auto` | the database fills it: `uuid`, `timestamp`, `date`, or an identity number |
| `default` / `defaultSql` | a plain value, or a SQL expression such as `"now() + interval '7 days'"` (your own text only, never user input) |
| `requiredOnCreate` | `add()` requires it, while the column stays nullable for old rows |
| `refersTo: 'table.field'`, `onDelete` | foreign key; `'cascade'`, `'setNull'` or `'restrict'` |
| `min`, `max`, `oneOf` | become a `CHECK` rule; `oneOf` also narrows the type |
| `length`, `fixed` | `VARCHAR(n)`, or `CHAR(n)` with `fixed` |
| `precision`, `scale` | `NUMERIC(p, s)` |
| `array` | a list, for example `string[]` |
| `values` | the values of an `enum` |
| `column` | column name (default: `createdAt` becomes `created_at`) |
| `renamedFrom` | the old column name, see [Migrations](#migrations) |

### Keys over several fields

```ts
const teamMembers = defineTable({
  name: 'team_members',
  fields: {
    teamId: { type: 'uuid' },
    userId: { type: 'uuid' },
    role:   { type: 'text', required: true, default: 'member' },
  },
  primaryKey: ['teamId', 'userId'],
});
// await db.teamMembers.get({ teamId, userId })
```

`unique: [['teamId', 'slug']]` and `foreignKeys: [{ fields, refTable, refFields, onDelete }]` work the same way.

## Queries

```ts
await db.users.add({ email: 'bo@example.com', name: 'Bo' });
await db.users.addMany([{ email: 'c@example.com', name: 'C' }]); // all or nothing
await db.users.get(id);                                          // record or null
await db.users.first({ where: { email: 'bo@example.com' } });    // record or null
await db.users.count({ where: [['age', '>', 18]] });
```

### Listing

```ts
await db.users.list({
  where: [['age', 'between', [18, 30]], ['name', 'ilike', 'a%']],
  sort: [['age', 'desc'], ['name', 'asc']],
  take: 20,
  skip: 0,
  select: ['id', 'name', 'age'], // only these fields (not together with `with`)
  distinct: true,                // then sort only by selected fields
});
```

- **Equality:** `{ name: 'Bo', age: null }` (`null` means `IS NULL`).
- **Operators:** `=`, `!=`, `<`, `<=`, `>`, `>=`, `like`, `ilike`, `in`, `not in`, `between`, and for list fields `contains` and `overlaps`.
- **OR:** `{ or: [{ name: 'Bo' }, [['age', '>', 40]]] }`, once, at the top level.
- A value of `undefined` is an error, so a filter is never dropped by accident.
- Inside a transaction, `lock: 'update'` or `'share'` locks the matching rows.

### Changing and removing

```ts
await db.users.change({ where: { id }, set: { name: 'Asha K', age: { increment: 1 } } });
await db.users.remove({ where: { id } });
```

Without a `where`, `change` and `remove` throw `UnsafeOperationError`. To touch every row, say `{ everything: true }`. The same applies to `db.users.truncate({ everything: true })`, which also takes `restartIdentity` and `cascade`.

### Insert or update

```ts
await db.users.upsert({ email: 'asha@example.com', name: 'Asha K' }, { on: ['email'] });
```

### Totals and groups

```ts
await db.users.aggregate({
  groupBy: ['age'],
  compute: { people: ['count'], newest: ['max', 'createdAt'] },
  sort: ['people', 'desc'],
});
```

`count` returns a number. `sum` and `avg` return strings.

### Raw SQL and previews

```ts
await db.sql('SELECT * FROM users WHERE age > $1', [18]);
db.users.explain('list', { where: [['age', '>', 18]] }); // the SQL, without running it
```

## Relations

`with` loads related records using one extra query per relation, so there is no N+1 problem.

```ts
await db.users.list({ with: ['posts'] });   // user.posts
await db.posts.list({ with: ['author'] });  // post.author
```

The table that a relation points at needs a single-field primary key.

## Transactions

```ts
await db.transaction(async (t) => {
  const user = await t.users.add({ email: 'd@example.com', name: 'D' });
  await t.posts.add({ userId: user.id, title: 'First' });
}); // commits if it finishes, rolls back if it throws
```

A nested transaction is a savepoint. Use one when a step may fail and the rest should still be saved:

```ts
await db.transaction(async (t) => {
  await t.users.add({ email: 'outer@example.com', name: 'Outer' }); // saved

  try {
    await t.transaction(async (inner) => {
      await inner.users.add({ email: 'outer@example.com', name: 'Duplicate' }); // fails
    });
  } catch {
    // only the inner work is undone
  }
});
```

- A bare `try/catch` around a failed query is not enough: PostgreSQL discards the whole transaction. `db.transaction` then throws `QueryError` to say nothing was saved.
- Inside a callback, use the object that callback was given (`inner`, not `t`). Never use `db`, which is outside the transaction.
- Nested transactions started together (`Promise.all`) run one after another, because they share one connection.

## Errors

Every error extends `SafeORMError`, keeps the original in `cause`, and has `table` and `fields` when known.

| error | when |
| --- | --- |
| `ValidationError` | bad input, caught before the database is touched |
| `UnsafeOperationError` | changing, removing or truncating every row without saying so |
| `UniqueError` | a unique value already exists |
| `ForeignKeyError` | a foreign key rule was broken |
| `NotNullError` | a required value is missing |
| `CheckError` | a `min`, `max` or `oneOf` rule was broken |
| `QueryError` | any other database problem |

## Migrations

**Unfinished.** You can compare your tables with a live database and get the SQL. There is no preview command or CLI yet, so read the SQL before running it, and try it on a copy first.

```ts
import { buildChangeSql, diff, introspect, modelFromTables, readConstraintNames } from '@adi-starkyy/omniorm';

const changes = diff(modelFromTables([users, posts]), await introspect(db.sql));
const statements = buildChangeSql(changes, await readConstraintNames(db.sql));
console.log(statements.join(';\n'));

await db.transaction(async (t) => {
  for (const sql of statements) await t.sql(sql);
});
```

- **Columns missing from your code are dropped**, with their data. Tables missing from your code are left alone.
- To rename without losing data, say what it was called: `fullName: { type: 'text', renamedFrom: 'name' }`, or `renamedFrom: 'users'` on a table.
- A change that would cut text or round a number is refused.

**Known limits**

- There are no data-loss warnings with row counts yet.
- Changes to `min`, `max` and `oneOf` are not detected, and new tables created this way do not get those rules.
- Changing the type of a column that has a default fails.
- Changing a date and time to `date`, or `double` to `real`, loses detail without warning.
- Some defaults show up as changes even when nothing changed.
- Enum values and indexes are not migrated.

## Reading a database

These only read, and need no table definitions.

```ts
import { describeDatabase, listDatabases, listSchemas, readTableStats } from '@adi-starkyy/omniorm';

await listDatabases(db.sql);
await listSchemas(db.sql);
await readTableStats(db.sql, 'public', { exact: true }); // sizes and row counts
await describeDatabase(db.sql, 'public');                // tables, views, indexes, checks, enums, comments
```

Each part is also available alone: `introspect`, `readViews`, `readIndexes`, `readChecks`, `readEnums`, `readComments`, `readPartitionedTables`.

## Roadmap

1. Data-loss warnings with real row counts
2. Plan preview, then apply in one transaction
3. Command-line tool
4. CHECK rules and indexes in migrations

## Contributing

Issues and questions are welcome.

```bash
npm install
npm test                    # unit tests, no database
npm run db:up               # PostgreSQL 16 in Docker, port 15433
npm run test:integration
npm run example
```

`src/sql` builds SQL with no I/O, `src/client` talks to PostgreSQL, `src/schema` checks definitions, and `src/migrate` compares and reads databases.

## License

[MIT](LICENSE) © Adrijo Bhowmik
