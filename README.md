# @adi-starkyy/omniorm (phase 1: the basic ORM)

A small TypeScript ORM for PostgreSQL with one runtime dependency (`pg`).
This is phase 1: tables, queries, related records and transactions.
The safe migration engine comes later (see the [Roadmap](#roadmap)).

- **Plain-object tables.** A table is ordinary data, so other tools can read it.
- **Types come from the definition.** No code generation.
- **Safe by default.** Values are always bound parameters (`$1`, `$2`). Names are checked and quoted in one function. `change` and `remove` refuse to run without a condition.

## Install

```bash
npm install @adi-starkyy/omniorm
```

Needs Node 20 or later and a PostgreSQL database.

## Quick start

```bash
npm install
npm run db:up        # PostgreSQL 16 on port 15433, database safeorm_test
npm run example      # runs examples/blog.ts
npm test             # unit tests (no database)
npm run test:integration
```

```ts
import { connect, defineTable } from '@adi-starkyy/omniorm';

const users = defineTable({
  name: 'users',
  fields: {
    id:        { type: 'uuid',      primary: true, auto: true },
    email:     { type: 'text',      required: true, unique: true },
    name:      { type: 'text',      required: true },
    age:       { type: 'integer' },
    isActive:  { type: 'boolean',   required: true, default: true },
    createdAt: { type: 'timestamp', required: true, auto: true },
  },
  hasMany: { posts: { table: 'posts', key: 'userId' } },
});

const posts = defineTable({
  name: 'posts',
  fields: {
    id:     { type: 'uuid', primary: true, auto: true },
    userId: { type: 'uuid', required: true, refersTo: 'users.id' },
    title:  { type: 'text', required: true },
    body:   { type: 'text' },
  },
  belongsTo: { author: { table: 'users', key: 'userId' } },
});

const db = connect('postgres://postgres:postgres@localhost:15433/safeorm_test', { users, posts });

const asha = await db.users.add({ email: 'asha@x.com', name: 'Asha' });
const adults = await db.users.list({ where: [['age', '>=', 18]], sort: ['name', 'asc'] });
await db.close();
```

## Defining tables

`defineTable({ name, fields, hasMany?, belongsTo? })` checks the definition and returns the same object, with its exact type kept.

**Field types** and what you get in JavaScript:

| type | JS type | PostgreSQL |
| --- | --- | --- |
| `text` | `string` | `TEXT` |
| `integer` | `number` | `INTEGER` |
| `bigint` | `string` (no precision lost) | `BIGINT` |
| `boolean` | `boolean` | `BOOLEAN` |
| `uuid` | `string` | `UUID` |
| `timestamp` | `Date` | `TIMESTAMPTZ` |
| `date` | `string` (`'2024-02-29'`) | `DATE` |
| `json` | anything JSON | `JSONB` |
| `decimal` | `string` (no precision lost) | `NUMERIC` |
| `smallint` | `number` | `SMALLINT` |
| `real` / `double` | `number` | `REAL` / `DOUBLE PRECISION` |
| `time` | `string` (`'09:30:00'`) | `TIME` |
| `datetime` | `string` (`'2024-05-01 10:00:00'`) | `TIMESTAMP` (no time zone) |
| `interval` | `string` (`'1 year 2 mons'`) | `INTERVAL` |
| `bytea` | `Buffer` | `BYTEA` |
| `inet` | `string` | `INET` |
| `enum` | one of its `values` | its own PostgreSQL enum type |

**Reading a database** (nothing needs to be registered as a table). Every function takes `db.sql` and only reads:

```ts
import { introspect, listDatabases, listSchemas, readTableStats, readIndexes, describeDatabase, typeParts } from '@adi-starkyy/omniorm';

await listDatabases(db.sql);                       // [{ name, sizeBytes }]
await listSchemas(db.sql);                         // ['public', 'billing']
await introspect(db.sql, 'public');                // tables, columns, keys, foreign keys
await readTableStats(db.sql, 'public', { exact: true }); // sizes and real row counts (exact reads every table)
await readIndexes(db.sql);  await readViews(db.sql);  await readChecks(db.sql);
await readEnums(db.sql);    await readComments(db.sql);  await readPartitionedTables(db.sql);
await describeDatabase(db.sql, 'public');          // all of the above in one object
typeParts('numeric(10,2)');                        // { base: 'numeric', precision: 10, scale: 2, array: false }
```

`introspect()` itself keeps to tables, columns and keys, so it can be compared with your code. The rest lives in the `read...` functions. Row counts are estimates unless you pass `exact: true`.

**Renaming:** to rename a column or table without losing data, say what it was called before:

```ts
fullName: { type: 'text', renamedFrom: 'name' },          // column "name" becomes "full_name"
defineTable({ name: 'people', renamedFrom: 'users', ... }) // table "users" becomes "people"
```

A migration then runs `RENAME COLUMN` / `RENAME TO`, so the data, keys and foreign keys stay. Nothing is guessed: without `renamedFrom` a changed name is a drop plus an add. Remove the `renamedFrom` line once the migration has run (leaving it is harmless). If the old name still exists in your code, the plan refuses.

**Type settings:**

- `{ type: 'text', length: 255 }` is `VARCHAR(255)`. Add `fixed: true` for `CHAR(n)`.
- `{ type: 'decimal', precision: 10, scale: 2 }` is `NUMERIC(10, 2)`.
- `array: true` makes a list: `{ type: 'text', array: true }` is `TEXT[]` and `string[]` in TypeScript. Works for text, integer, smallint, bigint, boolean, uuid, decimal, real and double. In `where`, a list field supports `=`, `!=`, `contains` (has all of these) and `overlaps` (has at least one).
- `{ type: 'enum', values: ['draft', 'live'] }` creates a PostgreSQL enum type named `table_column` (for example `posts_status`) and narrows the TypeScript type to the values. `createTables()` creates the type first.
- `timestamp` is `TIMESTAMPTZ`. Use `datetime` only when you really want a time without a time zone.
- `sum` and `avg` work on smallint, integer, bigint and decimal. `min`, `max` also work on real, double, text, dates and times.

**Field flags:** `primary`, `required`, `unique`, `default`, `auto`, `refersTo: 'table.field'`, `onDelete`, `min`, `max`, `oneOf`, `column`, `requiredOnCreate`, `length`, `fixed`, `precision`, `scale`, `array`, `values`.

- Field `createdAt` is stored in column `created_at` (`toSnakeCase`). Use `column: 'name'` to override.
- `primary` means "never null", just like `required`. A table has one primary key, which can be made of several fields (see below).
- `auto` lets the database fill the value: `uuid` (`gen_random_uuid()`), `timestamp` (`now()`), `date`, and `integer`/`bigint` (identity column).
- `requiredOnCreate: true` leaves the column nullable in the database, but `add()` rejects a record that leaves the field out (or gives `null`), both in the TypeScript type and at runtime. It protects old rows during future migrations.
- `onDelete` (needs `refersTo`) says what happens to this row when the row it points to is deleted:
  `'cascade'` deletes it too, `'setNull'` keeps it and clears the link (the field must not be `required`),
  `'restrict'` refuses the delete. Without `onDelete` the delete is refused (`ForeignKeyError`).
- `min` / `max` (any number type) and `oneOf` (text, integer) become a `CHECK` rule in the database.
  `oneOf: ['admin', 'member']` also narrows the TypeScript type to `'admin' | 'member'`. A broken rule throws `CheckError`.
  They are fixed values written in the table definition, so they are written into `CREATE TABLE` (like `default`).
- `defaultSql: "now() + interval '7 days'"` is a default written as a SQL expression (`default` only takes plain values). It goes into `CREATE TABLE` as raw SQL, so use text you wrote yourself, never user input. It cannot be combined with `default` or `auto`, and it makes the field optional in `add()`.
- Relations: `hasMany: { posts: { table: 'posts', key: 'userId' } }` means `posts.userId` points to `users.id`. `belongsTo: { author: { table: 'users', key: 'userId' } }` means `posts.userId` points to `users.id`. A field called `or` is not allowed.

**Keys over several fields.** These are settings on the table, next to `fields`. Each needs at least two fields; for one field, use the flag on the field.

```ts
export const teamMembers = defineTable({
  name: 'team_members',
  fields: {
    teamId: { type: 'uuid', refersTo: 'teams.id', onDelete: 'cascade' },
    userId: { type: 'uuid', refersTo: 'users.id', onDelete: 'cascade' },
    role: { type: 'text', required: true, default: 'member' },
  },
  primaryKey: ['teamId', 'userId'], // both fields are never null
});

export const notes = defineTable({
  name: 'notes',
  fields: { /* teamId, userId, slug ... */ },
  unique: [['teamId', 'slug']], // the pair must be unique, each field alone may repeat
  foreignKeys: [{ fields: ['teamId', 'userId'], refTable: 'team_members', refFields: ['teamId', 'userId'], onDelete: 'cascade' }],
});
```

- With a composite primary key, `get` takes an object: `db.teamMembers.get({ teamId, userId })`.
- `foreignKeys` entries need `refFields` that match the other table's primary key or a `unique` rule (same types, any order). This is checked in `connect()`.
- `upsert` can use these as `on`: `{ on: ['teamId', 'userId'] }`.
- Relations (`hasMany`, `belongsTo`) still need a single-field primary key on the table they point at.

**Types.** `RowOf<T>` is what you get back: required fields are `T`, others are `T | null`. `NewRowOf<T>` is what `add` accepts: fields that are `required` with no `default`/`auto` (and every `requiredOnCreate` field) are mandatory, the rest are optional.

## Connecting

```ts
const db = connect(url, { users, posts }, { log: (sql, params) => console.log(sql, params) });
```

- Uses a `pg.Pool`. `log` is optional and is called before every statement.
- `db.sql(text, params)` runs raw SQL with bound parameters.
- `db.createTables()` / `db.dropTables()` run `CREATE TABLE IF NOT EXISTS` / `DROP TABLE IF EXISTS` in the right order. **Only for tests and demos.** Real schema changes will use the migration engine.
- `db.close()` closes the pool.

## Methods

### `add` / `addMany`

```ts
const asha = await db.users.add({ email: 'asha@x.com', name: 'Asha' });
const saved = await db.users.addMany([{ email: 'a@x.com', name: 'A' }, { email: 'b@x.com', name: 'B' }]);
```

Return what was saved (including generated `id` and `createdAt`). Required fields and `requiredOnCreate` fields are checked before any SQL is sent. `addMany([])` throws. Big inputs are split so no statement has more than 65,535 parameters, and all batches run in one transaction (if one fails, none are saved).

### `get`

```ts
const one = await db.users.get(asha.id);   // the record, or null
```

### `list`

```ts
const rows = await db.users.list({
  where: [['age', '>=', 18], ['name', 'like', 'A%']],
  sort:  ['createdAt', 'desc'],          // or [['age', 'asc'], ['name', 'asc']]
  take:  20,                             // LIMIT
  skip:  0,                              // OFFSET
  with:  ['posts'],                      // load related records
});
```

**`where`**

- Short form: `{ email: 'a@x.com', isActive: true }` means all are equal. `null` means `IS NULL`.
- Long form: `[['age', '>=', 18], ['name', 'like', 'A%']]`, joined with AND.
- OR, once, at the top level: `{ or: [{ name: 'Bo' }, [['age', '>', 40]]] }`.
- Operators: `=`, `!=`, `<`, `<=`, `>`, `>=`, `like`, `ilike`, `in`, `not in`.
- `in` / `not in` send the whole list as one parameter (`= ANY($1)` / `<> ALL($1)`), so the list can be any length, even empty.
- Field names in `where`, `sort` and `set` must be real fields: a TypeScript error and a runtime error. A value of `undefined` is an error (it would silently drop the filter); use `null`.
- Without `sort`, PostgreSQL does not promise an order. Add `sort` when you use `take`/`skip`.

### `first`

Like `list`, but returns one record or `null`.

```ts
const first = await db.users.first({ where: { email: 'asha@x.com' } });
```

### `change`

```ts
const updated = await db.users.change({ where: { id: asha.id }, set: { name: 'Asha K' } });   // updated records
```

### `remove`

```ts
const howMany = await db.users.remove({ where: { id: asha.id } });   // number removed
```

**Safety:** `change` and `remove` throw `UnsafeOperationError` when `where` is missing or empty (`{}`, `[]`, `{ or: [] }`). TypeScript also requires `where` or `everything: true`. To touch every row, say so: `db.users.remove({ everything: true })`.

`db.users.truncate({ everything: true })` empties a table at once (`TRUNCATE`). It always needs `everything: true`. Add `restartIdentity: true` to restart auto numbers, and `cascade: true` to also empty the tables that point at it (use with care).

### `count`

```ts
const n = await db.users.count({ where: { isActive: true } });
```

### `explain`

Shows the SQL and parameters without running anything. Kinds: `add`, `list`, `first`, `change`, `remove`, `count`.

```ts
db.users.explain('list', { where: [['age', '>', 18]], take: 5 });
// { sql: 'SELECT ... FROM "users" WHERE "age" > $1 LIMIT $2', params: [18, 5] }
```

## Related records

`with` loads related records with **one extra query per relation**, then attaches them in memory (no N+1 problem).

```ts
const users = await db.users.list({ with: ['posts'] });    // user.posts: Post[]
const posts = await db.posts.list({ with: ['author'] });   // post.author: User | null
```

The result type includes only the relations you asked for.

## Transactions

```ts
await db.transaction(async (t) => {
  const u = await t.users.add({ email: 'b@x.com', name: 'Bo' });
  await t.posts.add({ userId: u.id, title: 'Hello' });
});   // commits if it finishes, rolls back if it throws
```

`t` has the same tables and methods as `db` and uses one connection. A nested `t.transaction(...)` uses a `SAVEPOINT`, so the inner part can fail and roll back alone while the outer transaction carries on.

To let one step fail and still save the rest, run it in a nested transaction and catch the error **around** it:

```ts
await db.transaction(async (t) => {
  await t.users.add({ email: 'outer@x.com', name: 'Outer' });       // saved

  try {
    await t.transaction(async (inner) => {
      await inner.users.add({ email: 'inner@x.com', name: 'Inner' }); // rolled back
      throw new Error('inner failed');
    });
  } catch {
    // only the inner work is undone
  }

  await t.users.add({ email: 'after@x.com', name: 'After' });       // saved
});
```

If you do not catch the error, the whole transaction rolls back.

A nested transaction is needed when a **database** error is involved. After any failed query PostgreSQL discards the whole transaction, so a bare `try/catch` around `t.users.add(...)` cannot save it. `db.transaction` then throws `QueryError` to tell you nothing was saved. Inside the callback use the object that callback was given: `inner` inside a nested transaction (using the outer `t` there throws), and never `db`, which is outside the transaction.

A transaction has one database connection, so nested transactions started together (`Promise.all`) run **one after another**, not in parallel.

## Errors

All extend `SafeORMError` and keep the original error in `cause`. Each has `table` and `fields` when known, and a plain-English message naming them.

| class | when |
| --- | --- |
| `ValidationError` | bad input, caught before the database is touched |
| `UnsafeOperationError` | `change`/`remove` without `where` |
| `UniqueError` | PostgreSQL 23505 |
| `ForeignKeyError` | PostgreSQL 23503 |
| `NotNullError` | PostgreSQL 23502 |
| `CheckError` | PostgreSQL 23514 (a `min`, `max` or `oneOf` rule was broken) |
| `QueryError` | any other database problem |

## Project layout

```
src/
  index.ts          public exports
  errors/           error classes
  schema/           table.ts (the shapes), define.ts (defineTable + checks)
  sql/              pure functions that build SQL + params, no I/O
    names.ts          quoteName, toSnakeCase, column mapping
    where.ts  select.ts  insert.ts  modify.ts  ddl.ts
  types/            row.ts (RowOf, NewRowOf), query.ts, relations.ts, api.ts
  client/           everything that talks to PostgreSQL
    connect.ts        connect() and the db object
    runner.ts         pg.Pool, transactions, savepoints (the only place that runs SQL)
    table-api.ts      the methods on db.<table>
    relations.ts      `with` loading
    registry.ts       checks at connect()
    pg-errors.ts      PostgreSQL errors -> SafeORM errors
tests/
  fixtures/         tables shared by the tests
  unit/             no database needed (also holds the compile-time type checks)
  integration/      real PostgreSQL
examples/blog.ts
```

## Roadmap

Not built yet:

- Migration engine: compare code-defined tables with the live database
- SQL preview and data-loss warnings (a preview page)
- Rename detection
- Pooled-connection-URL detection
- Batched nested inserts
- Other databases (all database calls are behind one `run(sql, params)` function for this reason)
- A CLI
