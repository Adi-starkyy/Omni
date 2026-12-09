// The typed public API: what db.<table> and db look like.

import type { Table } from '../schema/table.js';
import type { Built } from '../sql/types.js';
import type { Sort, Where } from './query.js';
import type { Registry, RelationName, WithRelations } from './relations.js';
import type { FieldName, NewRowOf, RowOf, TypeMap } from './row.js';

export interface ListOptions<T extends Table, W extends string = never> {
  where?: Where<FieldName<T>>;
  sort?: Sort<FieldName<T>>;
  /** LIMIT: how many records to return. */
  take?: number;
  /** OFFSET: how many records to skip. */
  skip?: number;
  /** Related records to load, using one extra query per relation. */
  with?: readonly W[];
}

// change/remove need EITHER a where OR `everything: true`. TypeScript enforces
// it here; a runtime check in sql.ts enforces it for plain JavaScript too.
type WhereOrEverything<T extends Table> = { where: Where<FieldName<T>>; everything?: undefined } | { everything: true; where?: undefined };

export type ChangeOptions<T extends Table> = WhereOrEverything<T> & { set: Partial<RowOf<T>> };
export type RemoveOptions<T extends Table> = WhereOrEverything<T>;
export interface CountOptions<T extends Table> {
  where?: Where<FieldName<T>>;
}

/** What explain() accepts for each kind of query. */
export interface ExplainArgs<T extends Table> {
  add: NewRowOf<T>;
  list: ListOptions<T>;
  first: ListOptions<T>;
  change: ChangeOptions<T>;
  remove: RemoveOptions<T>;
  count: CountOptions<T>;
}

type PrimaryField<T extends Table> = {
  [K in keyof T['fields']]: T['fields'][K] extends { primary: true } ? K : never;
}[keyof T['fields']];

export type PrimaryKeyOf<T extends Table> = TypeMap[T['fields'][PrimaryField<T>]['type']];

export interface TableApi<T extends Table, Tables extends Registry> {
  /** Insert one record. Returns what was saved. */
  add(record: NewRowOf<T>): Promise<RowOf<T>>;
  /** Insert many records in one INSERT (split into batches if huge, all in one transaction). */
  addMany(records: NewRowOf<T>[]): Promise<RowOf<T>[]>;
  /** One record by primary key, or null. */
  get(id: PrimaryKeyOf<T>): Promise<RowOf<T> | null>;
  list<W extends RelationName<T> = never>(options?: ListOptions<T, W>): Promise<WithRelations<T, Tables, W>[]>;
  first<W extends RelationName<T> = never>(options?: ListOptions<T, W>): Promise<WithRelations<T, Tables, W> | null>;
  /** Update matching records. Returns the updated records. */
  change(options: ChangeOptions<T>): Promise<RowOf<T>[]>;
  /** Delete matching records. Returns how many were removed. */
  remove(options: RemoveOptions<T>): Promise<number>;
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
