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
}

type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type FieldName<T extends Table> = keyof T['fields'] & string;

// A field that can never be null: `required`, or the primary key.
type NotNull<F> = F extends { required: true } ? true : F extends { primary: true } ? true : false;

// The JS type of a field. `oneOf: ['a', 'b']` narrows text to 'a' | 'b'.
type ValueType<F extends Field> = F extends { oneOf: readonly (infer U)[] } ? U : TypeMap[F['type']];

type Stored<F extends Field> = NotNull<F> extends true ? ValueType<F> : ValueType<F> | null;

/** What you get back: required fields are `T`, all others are `T | null`. */
export type RowOf<T extends Table> = Simplify<{ -readonly [K in keyof T['fields']]: Stored<T['fields'][K]> }>;

// For add(): which fields must the caller give?
type Mandatory<F> = F extends { requiredOnCreate: true }
  ? true
  : F extends { default: unknown }
    ? false
    : F extends { auto: true }
      ? false
      : NotNull<F>;

type MandatoryKeys<T extends Table> = {
  [K in keyof T['fields']]: Mandatory<T['fields'][K]> extends true ? K : never;
}[keyof T['fields']];

type OptionalKeys<T extends Table> = Exclude<keyof T['fields'], MandatoryKeys<T>>;

// A requiredOnCreate field has a nullable column, but add() wants a real value for it.
type Given<F extends Field> = F extends { requiredOnCreate: true } ? ValueType<F> : Stored<F>;

/** What you pass to add(): required fields without a default/auto are mandatory, the rest optional. */
export type NewRowOf<T extends Table> = Simplify<
  { -readonly [K in MandatoryKeys<T>]: Given<T['fields'][K]> } & {
    -readonly [K in OptionalKeys<T>]?: Given<T['fields'][K]>;
  }
>;
