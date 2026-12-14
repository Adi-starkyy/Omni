// A neutral description of a database schema. Both sides of a migration are
// turned into this shape (the tables from code, and the live database), so
// they can be compared without knowing where each one came from.
//
// Names are real database names (created_at, not createdAt), and types are
// PostgreSQL's own (timestamptz, not timestamp).

export type ReferentialAction = 'no action' | 'restrict' | 'cascade' | 'set null' | 'set default';

export interface ColumnModel {
  name: string;
  /** Lower-case PostgreSQL type name, e.g. 'text', 'varchar(255)', 'numeric(10,2)', 'text[]' or 'timestamptz'. */
  type: string;
  nullable: boolean;
  /** The default expression as PostgreSQL prints it, without type casts: `now()`, `'member'`, `true`. */
  default: string | null;
  /** True for GENERATED ... AS IDENTITY columns. These have no default expression. */
  identity: boolean;
  /** For an enum column: its allowed values, in order. Left out for every other type. */
  enumValues?: string[];
  /** The column's old name, when the code says it was renamed. Only the code side has it. */
  renamedFrom?: string;
}

export interface ForeignKeyModel {
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: ReferentialAction;
}

export interface TableModel {
  name: string;
  columns: ColumnModel[];
  /** Empty when the table has no primary key. */
  primaryKey: string[];
  /** One entry per unique constraint, each a list of columns. */
  unique: string[][];
  foreignKeys: ForeignKeyModel[];
  /** The table's old name, when the code says it was renamed. Only the code side has it. */
  renamedFrom?: string;
}

export interface SchemaModel {
  tables: TableModel[];
}
