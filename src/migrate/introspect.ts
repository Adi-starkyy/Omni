import { normalizeDefault, normalizeType } from './defaults.js';
import { constraintKey, type ConstraintNames } from './change-sql.js';
import type { ColumnModel, ReferentialAction, SchemaModel, TableModel } from './model.js';

/** Anything that runs a query with bound parameters. `db.sql` fits. */
export type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

// Ordinary tables only (relkind 'r'), no dropped columns, no system columns.
const COLUMNS_SQL = `
  SELECT c.relname::text AS table_name,
         a.attname::text AS column_name,
         format_type(a.atttypid, a.atttypmod) AS type,
         a.attnotnull AS not_null,
         a.attidentity IN ('a', 'd') AS identity,
         pg_get_expr(d.adbin, d.adrelid) AS default_expr,
         (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = a.atttypid) AS enum_values
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE n.nspname = $1
     AND c.relkind = 'r'
     AND a.attnum > 0
     AND NOT a.attisdropped
   ORDER BY c.relname, a.attnum`;

// Primary keys, unique constraints and foreign keys, with their columns in order.
const CONSTRAINTS_SQL = `
  SELECT c.relname::text AS table_name,
         k.contype AS kind,
         ARRAY(SELECT a.attname::text
                 FROM unnest(k.conkey) WITH ORDINALITY u(attnum, position)
                 JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
                ORDER BY u.position) AS columns,
         rc.relname::text AS ref_table,
         ARRAY(SELECT a.attname::text
                 FROM unnest(k.confkey) WITH ORDINALITY u(attnum, position)
                 JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = u.attnum
                ORDER BY u.position) AS ref_columns,
         k.confdeltype AS on_delete,
         k.conname::text AS name
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_class rc ON rc.oid = k.confrelid
   WHERE n.nspname = $1
     AND c.relkind = 'r'
     AND k.contype IN ('p', 'u', 'f')
   ORDER BY c.relname, k.conname`;

interface ColumnRow {
  table_name: string;
  column_name: string;
  type: string;
  not_null: boolean;
  identity: boolean;
  default_expr: string | null;
  /** The labels of an enum column, in order. Null for every other type. */
  enum_values?: string[] | null;
}

interface ConstraintRow {
  table_name: string;
  kind: 'p' | 'u' | 'f';
  columns: string[];
  ref_table: string | null;
  ref_columns: string[] | null;
  on_delete: string;
  name?: string;
}

const DELETE_ACTIONS: Record<string, ReferentialAction> = {
  a: 'no action',
  r: 'restrict',
  c: 'cascade',
  n: 'set null',
  d: 'set default',
};

/** Describes the tables that exist in the database right now, in the same shape as modelFromTables. */
export async function introspect(query: QueryFn, schema = 'public'): Promise<SchemaModel> {
  const columnRows = (await query(COLUMNS_SQL, [schema])).rows as unknown as ColumnRow[];
  const constraintRows = (await query(CONSTRAINTS_SQL, [schema])).rows as unknown as ConstraintRow[];

  const tables = new Map<string, TableModel>();
  for (const row of columnRows) {
    let table = tables.get(row.table_name);
    if (!table) {
      table = { name: row.table_name, columns: [], primaryKey: [], unique: [], foreignKeys: [] };
      tables.set(row.table_name, table);
    }
    table.columns.push(columnModel(row));
  }

  for (const row of constraintRows) {
    const table = tables.get(row.table_name);
    if (!table) continue;
    if (row.kind === 'p') {
      table.primaryKey = row.columns;
    } else if (row.kind === 'u') {
      table.unique.push(row.columns);
    } else {
      table.foreignKeys.push({
        columns: row.columns,
        refTable: row.ref_table!,
        refColumns: row.ref_columns!,
        onDelete: DELETE_ACTIONS[row.on_delete] ?? 'no action',
      });
    }
  }

  return { tables: [...tables.values()] };
}

/** The real names of the primary keys, unique constraints and foreign keys, needed to drop them. */
export async function readConstraintNames(query: QueryFn, schema = 'public'): Promise<ConstraintNames> {
  const rows = (await query(CONSTRAINTS_SQL, [schema])).rows as unknown as ConstraintRow[];
  const names = new Map<string, string>();
  for (const row of rows) {
    if (!row.name) continue;
    if (row.kind === 'p') names.set(constraintKey.primaryKey(row.table_name), row.name);
    else if (row.kind === 'u') names.set(constraintKey.unique(row.table_name, row.columns), row.name);
    else names.set(constraintKey.foreignKey(row.table_name, { columns: row.columns, refTable: row.ref_table!, refColumns: row.ref_columns! }), row.name);
  }
  return names;
}

function columnModel(row: ColumnRow): ColumnModel {
  const type = normalizeType(row.type);
  return {
    name: row.column_name,
    type,
    nullable: !row.not_null,
    default: normalizeDefault(type, row.default_expr),
    identity: row.identity,
    ...(row.enum_values ? { enumValues: row.enum_values } : {}),
  };
}
