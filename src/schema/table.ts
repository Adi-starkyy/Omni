// The shapes of a table definition. A table is a plain object: ordinary data that
// other code (like the future migration engine) can read directly.

export type FieldType = 'text' | 'integer' | 'bigint' | 'boolean' | 'uuid' | 'timestamp' | 'date' | 'json' | 'decimal';

export interface Field {
  type: FieldType;
  /** The primary key. Never null. A table can have at most one. */
  primary?: boolean;
  /** NOT NULL in the database. */
  required?: boolean;
  /** Column stays nullable, but add() refuses records that leave this field out. */
  requiredOnCreate?: boolean;
  unique?: boolean;
  /** Default value, written into CREATE TABLE. */
  default?: unknown;
  /** The database fills it in (uuid, timestamp, date, integer, bigint). */
  auto?: boolean;
  /** Foreign key, written as 'table.field', for example 'users.id'. */
  refersTo?: `${string}.${string}`;
  /** Override the database column name (default: the field name in snake_case). */
  column?: string;
}

export interface Relation {
  /** Name of the other table. */
  table: string;
  /** The field that links the two tables (it lives on the "many" side, see README). */
  key: string;
}

export interface Table {
  name: string;
  fields: Record<string, Field>;
  hasMany?: Record<string, Relation>;
  belongsTo?: Record<string, Relation>;
}
