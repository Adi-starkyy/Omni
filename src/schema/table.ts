// The shapes of a table definition. A table is a plain object: ordinary data that
// other code (like the future migration engine) can read directly.

export type FieldType =
  | 'text'
  | 'integer'
  | 'bigint'
  | 'smallint'
  | 'boolean'
  | 'uuid'
  | 'timestamp'
  | 'datetime'
  | 'date'
  | 'time'
  | 'interval'
  | 'json'
  | 'decimal'
  | 'real'
  | 'double'
  | 'bytea'
  | 'inet'
  | 'enum';

/** cascade: delete this row too. setNull: keep it, clear the link. restrict: refuse the delete. */
export type OnDelete = 'cascade' | 'setNull' | 'restrict';

export interface Field {
  type: FieldType;
  /** The primary key. Never null. For a key made of several fields, use `primaryKey` on the table instead. */
  primary?: boolean;
  /** NOT NULL in the database. */
  required?: boolean;
  /** Column stays nullable, but add() refuses records that leave this field out. */
  requiredOnCreate?: boolean;
  unique?: boolean;
  /** Default value, written into CREATE TABLE. */
  default?: unknown;
  /**
   * Default written as a SQL expression, for example `now() + interval '7 days'`.
   * It goes into CREATE TABLE as raw SQL, so it must be text you wrote yourself, never user input.
   */
  defaultSql?: string;
  /** The database fills it in (uuid, timestamp, date, integer, bigint). */
  auto?: boolean;
  /** Foreign key, written as 'table.field', for example 'users.id'. */
  refersTo?: `${string}.${string}`;
  /** Override the database column name (default: the field name in snake_case). */
  column?: string;
  /** What happens to this row when the row it refers to is deleted (needs `refersTo`). Default: the delete is refused. */
  onDelete?: OnDelete;
  /** Smallest allowed value (a number type). Becomes a CHECK rule in the database. */
  min?: number;
  /** Largest allowed value (a number type). Becomes a CHECK rule in the database. */
  max?: number;
  /** For `text`: at most this many characters. Becomes VARCHAR(n), or CHAR(n) with `fixed`. */
  length?: number;
  /** For `text` with `length`: always exactly that many characters (CHAR(n)). Shorter values are padded with spaces. */
  fixed?: boolean;
  /** For `decimal`: the total number of digits, written NUMERIC(precision, scale). */
  precision?: number;
  /** For `decimal` with `precision`: how many of those digits come after the decimal point (default 0). */
  scale?: number;
  /** A list of values instead of one. Works for text, integer, smallint, bigint, boolean, uuid, decimal, real and double. */
  array?: boolean;
  /**
   * The database column name this field had before. A migration then renames the column and
   * keeps its data. Remove the line after the migration has run.
   */
  renamedFrom?: string;
  /** For `enum`: the allowed values. The database gets its own enum type, and the TypeScript type is narrowed to them. */
  values?: readonly string[];
  /** The only allowed values (text or integer). Becomes a CHECK rule, and narrows the TypeScript type. */
  oneOf?: readonly (string | number)[];
}

export interface Relation {
  /** Name of the other table. */
  table: string;
  /** The field that links the two tables (it lives on the "many" side, see README). */
  key: string;
}

/** A foreign key that uses two or more fields together. For one field, use `refersTo` on the field. */
export interface ForeignKey {
  /** The fields on this table that hold the link. */
  fields: readonly string[];
  /** The other table, by name. */
  refTable: string;
  /** The matching fields on the other table, in the same order. They must be its primary key or a unique rule. */
  refFields: readonly string[];
  /** What happens to this row when the row it refers to is deleted. Default: the delete is refused. */
  onDelete?: OnDelete;
}

export interface Table {
  name: string;
  fields: Record<string, Field>;
  /** A primary key made of two or more fields, for example ['teamId', 'userId']. For one field, use `primary: true`. */
  primaryKey?: readonly string[];
  /** Rules that make a combination of two or more fields unique, for example [['teamId', 'slug']]. */
  unique?: readonly (readonly string[])[];
  /** Foreign keys that use two or more fields. */
  foreignKeys?: readonly ForeignKey[];
  hasMany?: Record<string, Relation>;
  belongsTo?: Record<string, Relation>;
  /**
   * The database name this table had before. A migration then renames the table instead of
   * dropping the old one and creating a new one. Remove the line after the migration has run.
   */
  renamedFrom?: string;
}
