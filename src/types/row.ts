// Row types: what you get back (RowOf) and what you pass to add (NewRowOf).
// They read the table definition (made with `as const` / defineTable). No code generation.
//
// These are deliberately plain. Where a fancier type was possible (for example
// checking that a where value matches its field), the simpler one was chosen.

import type { Field, Table } from '../schema/table.js';

/** Which JS type each database type becomes. */
export interface TypeMap {
  text: string;
  integer: number;
  bigint: string; // bigint and decimal come back as strings so no precision is lost
  boolean: boolean;
  uuid: string;
  timestamp: Date;
  date: string; // 'YYYY-MM-DD'
  json: unknown;
  decimal: string;
  smallint: number;
  real: number;
  double: number;
  time: string; // 'HH:MM:SS'
  datetime: string; // 'YYYY-MM-DD HH:MM:SS', no time zone
  interval: string; // '1 day', '02:00:00'
  bytea: Buffer;
  inet: string;
  enum: string; // narrowed to the field's `values`
}

type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type FieldName<T extends Table> = keyof T['fields'] & string;

// A field that can never be null: `required`, or the primary key.
type NotNull<F> = F extends { required: true } ? true : F extends { primary: true } ? true : false;

// The fields of a composite primary key (primaryKey: ['a', 'b']). They can never be null either.
type KeyFields<T extends Table> = T extends { primaryKey: readonly (infer P)[] } ? P : never;

// The JS type of one value. `oneOf: ['a', 'b']` narrows text to 'a' | 'b', and so do the `values` of an enum.
type OneValue<F extends Field> = F extends { oneOf: readonly (infer U)[] }
  ? U
  : F extends { values: readonly (infer V)[] }
    ? V
    : TypeMap[F['type']];

// A field with `array: true` holds a list of those values.
type ValueType<F extends Field> = F extends { array: true } ? OneValue<F>[] : OneValue<F>;

type Stored<F extends Field> = NotNull<F> extends true ? ValueType<F> : ValueType<F> | null;

// Like Stored, but also knows about composite key fields.
type StoredAt<T extends Table, K extends keyof T['fields']> = K extends KeyFields<T> ? ValueType<T['fields'][K]> : Stored<T['fields'][K]>;

/** What you get back: required fields are `T`, all others are `T | null`. */
export type RowOf<T extends Table> = Simplify<{ -readonly [K in keyof T['fields']]: StoredAt<T, K> }>;

// For add(): which fields must the caller give?
type Mandatory<T extends Table, K extends keyof T['fields']> = T['fields'][K] extends { requiredOnCreate: true }
  ? true
  : T['fields'][K] extends { default: unknown }
    ? false
    : T['fields'][K] extends { defaultSql: unknown }
      ? false
      : T['fields'][K] extends { auto: true }
        ? false
        : K extends KeyFields<T>
          ? true
          : NotNull<T['fields'][K]>;

type MandatoryKeys<T extends Table> = {
  [K in keyof T['fields']]: Mandatory<T, K> extends true ? K : never;
}[keyof T['fields']];

type OptionalKeys<T extends Table> = Exclude<keyof T['fields'], MandatoryKeys<T>>;

// A requiredOnCreate field has a nullable column, but add() wants a real value for it.
type Given<T extends Table, K extends keyof T['fields']> = T['fields'][K] extends { requiredOnCreate: true }
  ? ValueType<T['fields'][K]>
  : StoredAt<T, K>;

/** What you pass to add(): required fields without a default/auto are mandatory, the rest optional. */
export type NewRowOf<T extends Table> = Simplify<
  { -readonly [K in MandatoryKeys<T>]: Given<T, K> } & {
    -readonly [K in OptionalKeys<T>]?: Given<T, K>;
  }
>;
