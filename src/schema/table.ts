// The shapes of a table definition. A table is a plain object: ordinary data that
// other code (like the future migration engine) can read directly.

export type FieldType = 'text' | 'integer' | 'bigint' | 'boolean' | 'uuid' | 'timestamp' | 'date' | 'json' | 'decimal';

/** cascade: delete this row too. setNull: keep it, clear the link. restrict: refuse the delete. */
export type OnDelete = 'cascade' | 'setNull' | 'restrict';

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
  /** What happens to this row when the row it refers to is deleted (needs `refersTo`). Default: the delete is refused. */
  onDelete?: OnDelete;
  /** Smallest allowed value (integer, bigint, decimal). Becomes a CHECK rule in the database. */
  min?: number;
  /** Largest allowed value (integer, bigint, decimal). Becomes a CHECK rule in the database. */
  max?: number;
  /** The only allowed values (text or integer). Becomes a CHECK rule, and narrows the TypeScript type. */
  oneOf?: readonly (string | number)[];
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
