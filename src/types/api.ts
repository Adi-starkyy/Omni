// The typed public API: what db.<table> and db look like.

import type { Table } from '../schema/table.js';
import type { Built } from '../sql/types.js';
import type { Sort, Where } from './query.js';
import type { Registry, RelationName, WithRelations } from './relations.js';
import type { FieldName, NewRowOf, RowOf, TypeMap } from './row.js';

export interface ListOptions<T extends Table, W extends string = never, S extends string = FieldName<T>> {
  where?: Where<FieldName<T>>;
  sort?: Sort<FieldName<T>>;
  /** LIMIT: how many records to return. */
  take?: number;
  /** OFFSET: how many records to skip. */
  skip?: number;
  /** Related records to load, using one extra query per relation. */
  with?: readonly W[];
  /** Load only these fields. Cannot be combined with `with`. */
  select?: readonly S[];
  /** Drop duplicate rows. Compares the fields you selected. */
  distinct?: boolean;
  /** Keep the matching rows locked until the transaction ends. Use it inside db.transaction. */
  lock?: 'update' | 'share';
}

type Simplify<T> = { [K in keyof T]: T[K] } & {};

// With `select` you get just those fields; without it, the whole row plus the relations asked for.
type Loaded<T extends Table, Tables extends Registry, W extends string, S extends string> = [S] extends [never]
  ? WithRelations<T, Tables, W>
  : Simplify<Pick<RowOf<T>, S & keyof RowOf<T>>>;

// change/remove need EITHER a where OR `everything: true`. TypeScript enforces
// it here; a runtime check in sql.ts enforces it for plain JavaScript too.
type WhereOrEverything<T extends Table> = { where: Where<FieldName<T>>; everything?: undefined } | { everything: true; where?: undefined };

/** For number fields: change the value in the database, e.g. `{ increment: 1 }`. */
export type Delta = { increment: number | string } | { decrement: number | string };

type ChangeValues<T extends Table> = {
  [K in keyof T['fields']]?: RowOf<T>[K] | (T['fields'][K] extends { type: DeltaType; array?: undefined } ? Delta : never);
};

export type ChangeOptions<T extends Table> = WhereOrEverything<T> & { set: ChangeValues<T> };
export type RemoveOptions<T extends Table> = WhereOrEverything<T>;
export interface CountOptions<T extends Table> {
  where?: Where<FieldName<T>>;
}

export interface UpsertOptions<T extends Table> {
  /** The fields that decide "already exists": the primary key or a unique field. */
  on: readonly FieldName<T>[];
  /** Fields to overwrite when the record exists. Default: every field you gave, except `on`. */
  update?: readonly FieldName<T>[];
}

// increment and decrement work on these. sum and avg only on the exact ones (real and double come back as floats).
type DeltaType = 'smallint' | 'integer' | 'bigint' | 'decimal' | 'real' | 'double';
type ExactNumberType = 'smallint' | 'integer' | 'bigint' | 'decimal';

type NumberFieldName<T extends Table> = {
  [K in FieldName<T>]: T['fields'][K] extends { type: ExactNumberType; array?: undefined } ? K : never;
}[FieldName<T>];

/** ['count'], ['count', field], ['sum' | 'avg', numberField], ['min' | 'max', field] */
export type AggregateSpec<T extends Table> =
  | readonly ['count']
  | readonly ['count', FieldName<T>]
  | readonly ['sum' | 'avg', NumberFieldName<T>]
  | readonly ['min' | 'max', FieldName<T>];

export interface AggregateOptions<T extends Table, G extends string, C extends Record<string, AggregateSpec<T>>> {
  where?: Where<FieldName<T>>;
  /** One result row per distinct combination of these fields. */
  groupBy?: readonly G[];
  /** Result name -> calculation, for example `{ revenue: ['sum', 'total'] }`. */
  compute: C;
  /** Sort by a groupBy field or a result name. NoInfer: a wrong name here must be an error, not widen `G`. */
  sort?: NoInfer<Sort<G | (keyof C & string)>>;
  take?: number;
  skip?: number;
}

// count is a number; sum and avg are text (like decimal, so no precision is lost); min and max keep the field's type.
// A group over no rows has no value, hence the `| null`.
type AggregateValue<T extends Table, S> = S extends readonly ['count', ...unknown[]]
  ? number
  : S extends readonly ['sum' | 'avg', unknown]
    ? string | null
    : S extends readonly ['min' | 'max', infer F extends FieldName<T>]
      ? RowOf<T>[F] | null
      : never;

export type AggregateRow<T extends Table, G extends string, C extends Record<string, AggregateSpec<T>>> = Simplify<
  Pick<RowOf<T>, G & keyof RowOf<T>> & { -readonly [A in keyof C]: AggregateValue<T, C[A]> }
>;

/** What explain() accepts for each kind of query. */
export interface ExplainArgs<T extends Table> {
  add: NewRowOf<T>;
  list: ListOptions<T>;
  first: ListOptions<T>;
  change: ChangeOptions<T>;
  remove: RemoveOptions<T>;
  truncate: { everything: true; restartIdentity?: boolean; cascade?: boolean };
  count: CountOptions<T>;
  aggregate: AggregateOptions<T, FieldName<T>, Record<string, AggregateSpec<T>>>;
}

type PrimaryField<T extends Table> = {
  [K in keyof T['fields']]: T['fields'][K] extends { primary: true } ? K : never;
}[keyof T['fields']];

// A single-field key is just its value; a composite key is an object with one value per key field.
export type PrimaryKeyOf<T extends Table> = T extends { primaryKey: readonly (infer P)[] }
  ? Simplify<Pick<RowOf<T>, P & keyof RowOf<T>>>
  : TypeMap[T['fields'][PrimaryField<T>]['type']];

export interface TableApi<T extends Table, Tables extends Registry> {
  /** Insert one record. Returns what was saved. */
  add(record: NewRowOf<T>): Promise<RowOf<T>>;
  /** Insert many records in one INSERT (split into batches if huge, all in one transaction). */
  addMany(records: NewRowOf<T>[]): Promise<RowOf<T>[]>;
  /** One record by primary key, or null. */
  get(id: PrimaryKeyOf<T>): Promise<RowOf<T> | null>;
  list<W extends RelationName<T> = never, S extends FieldName<T> = never>(
    options?: ListOptions<T, W, S>,
  ): Promise<Loaded<T, Tables, W, S>[]>;
  first<W extends RelationName<T> = never, S extends FieldName<T> = never>(
    options?: ListOptions<T, W, S>,
  ): Promise<Loaded<T, Tables, W, S> | null>;
  /** Insert the record, or update the existing one when `on` matches. Returns the saved record. */
  upsert(record: NewRowOf<T>, options: UpsertOptions<T>): Promise<RowOf<T>>;
  /** Totals, averages, smallest and largest values, optionally per group. */
  aggregate<const C extends Record<string, AggregateSpec<T>>, G extends FieldName<T> = never>(
    options: AggregateOptions<T, G, C>,
  ): Promise<AggregateRow<T, G, C>[]>;
  /** Update matching records. Returns the updated records. */
  change(options: ChangeOptions<T>): Promise<RowOf<T>[]>;
  /** Delete matching records. Returns how many were removed. */
  remove(options: RemoveOptions<T>): Promise<number>;
  /**
   * Empty the whole table at once (TRUNCATE). It needs `everything: true`, like removing every row.
   * `cascade: true` also empties the tables that point at this one, so use it with care.
   */
  truncate(options: { everything: true; restartIdentity?: boolean; cascade?: boolean }): Promise<void>;
  count(options?: CountOptions<T>): Promise<number>;
  /** The SQL that would run, without running it. */
  explain<K extends keyof ExplainArgs<T>>(kind: K, options?: ExplainArgs<T>[K]): Built;
}

export type TablesApi<Tables extends Registry> = { [K in keyof Tables]: TableApi<Tables[K], Tables> };

export interface RawResult {
  rows: Record<string, unknown>[];
  rowCount: number;
}

export interface DbMethods<Tables extends Registry> {
  /** Run raw SQL. Values must go in `params` ($1, $2, ...). */
  sql(text: string, params?: unknown[]): Promise<RawResult>;
  /** Create all tables (IF NOT EXISTS). For tests and demos only. */
  createTables(): Promise<void>;
  /** Drop all tables. For tests and demos only. */
  dropTables(): Promise<void>;
  /** Commits if `fn` finishes, rolls back if it throws. Nested calls use SAVEPOINTs. */
  transaction<R>(fn: (t: Tx<Tables>) => Promise<R>): Promise<R>;
}

/** The object inside a transaction: same tables and methods, one connection. */
export type Tx<Tables extends Registry> = TablesApi<Tables> & DbMethods<Tables>;

export type Db<Tables extends Registry> = Tx<Tables> & {
  /** Close all connections. */
  close(): Promise<void>;
};
