// Types for related records loaded with `with`.

import type { Table } from '../schema/table.js';
import type { RowOf } from './row.js';

type HasManyOf<T> = T extends { hasMany: infer H } ? H : {};
type BelongsToOf<T> = T extends { belongsTo: infer B } ? B : {};

export type RelationName<T extends Table> = (keyof HasManyOf<T> | keyof BelongsToOf<T>) & string;

export type Registry = Record<string, Table>;

// The row type of the related table, found by its `name`.
type RelatedRow<Tables extends Registry, R> = R extends { table: infer N }
  ? Extract<Tables[keyof Tables], { name: N }> extends infer Other extends Table
    ? RowOf<Other>
    : never
  : never;

type RelationValue<T extends Table, Tables extends Registry, N> = N extends keyof HasManyOf<T>
  ? RelatedRow<Tables, HasManyOf<T>[N]>[]
  : N extends keyof BelongsToOf<T>
    ? RelatedRow<Tables, BelongsToOf<T>[N]> | null
    : never;

/** A row plus ONLY the relations that were asked for with `with`. */
export type WithRelations<T extends Table, Tables extends Registry, W extends string> = RowOf<T> & {
  [N in W]: RelationValue<T, Tables, N>;
};
