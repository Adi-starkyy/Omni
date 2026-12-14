// Read-only questions about a database that introspect() does not answer:
// which databases and schemas exist, how big the tables are, and the things
// that are not part of the table model (views, indexes, check rules, enums,
// comments, partitioned tables).
//
// Every function takes anything that runs a query (`db.sql` fits), only reads,
// and never needs a table to be registered in code.

import { introspect, type QueryFn } from './introspect.js';
import type { SchemaModel } from './model.js';

const schemaOf = async (query: QueryFn, sql: string, schema: string) => (await query(sql, [schema])).rows;

// ---------------------------------------------------------------------------
// Databases and schemas
// ---------------------------------------------------------------------------

export interface DatabaseInfo {
  name: string;
  sizeBytes: number;
}

/** The databases on the server you are connected to (templates are left out). */
export async function listDatabases(query: QueryFn): Promise<DatabaseInfo[]> {
  const { rows } = await query(`
    SELECT datname::text AS name, pg_database_size(oid)::text AS size_bytes
      FROM pg_database
     WHERE NOT datistemplate AND datallowconn
     ORDER BY datname`);
  return rows.map((row) => ({ name: String(row.name), sizeBytes: Number(row.size_bytes) }));
}

/** The schemas of the current database, without PostgreSQL's own (pg_catalog, information_schema, ...). */
export async function listSchemas(query: QueryFn): Promise<string[]> {
  const { rows } = await query(`
    SELECT nspname::text AS name
      FROM pg_namespace
     WHERE left(nspname, 3) <> 'pg_' AND nspname <> 'information_schema'
     ORDER BY nspname`);
  return rows.map((row) => String(row.name));
}

// ---------------------------------------------------------------------------
// Sizes and row counts
// ---------------------------------------------------------------------------

export interface TableStats {
  name: string;
  /** PostgreSQL's own estimate. Null if the table has never been analyzed. Cheap, but not exact. */
  estimatedRows: number | null;
  /** The real number of rows. Only filled in when `exact: true`, because it reads the whole table. */
  rows?: number;
  /** The table, its indexes and its extra storage together. */
  totalBytes: number;
  tableBytes: number;
  indexBytes: number;
}

// A name read from the catalog may be anything, so it is quoted the standard way
// (double quotes, inner quotes doubled) instead of being refused.
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Size and row count of every table in a schema. `exact: true` counts the rows for real (slow on big tables). */
export async function readTableStats(query: QueryFn, schema = 'public', options: { exact?: boolean } = {}): Promise<TableStats[]> {
  const rows = await schemaOf(
    query,
    `SELECT c.relname::text AS name,
            c.reltuples::bigint::text AS estimated_rows,
            pg_total_relation_size(c.oid)::text AS total_bytes,
            pg_relation_size(c.oid)::text AS table_bytes,
            pg_indexes_size(c.oid)::text AS index_bytes
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'm')
      ORDER BY c.relname`,
    schema,
  );

  const stats: TableStats[] = rows.map((row) => ({
    name: String(row.name),
    estimatedRows: Number(row.estimated_rows) < 0 ? null : Number(row.estimated_rows), // -1 means "never analyzed"
    totalBytes: Number(row.total_bytes),
    tableBytes: Number(row.table_bytes),
    indexBytes: Number(row.index_bytes),
  }));

  if (options.exact) {
    for (const table of stats) {
      const result = await query(`SELECT count(*)::text AS n FROM ${quoted(schema)}.${quoted(table.name)}`);
      table.rows = Number(result.rows[0].n);
    }
  }
  return stats;
}

// ---------------------------------------------------------------------------
// Things that are not part of the table model
// ---------------------------------------------------------------------------

export interface ViewInfo {
  name: string;
  materialized: boolean;
  /** The SELECT behind the view, as PostgreSQL prints it. */
  definition: string;
}

export async function readViews(query: QueryFn, schema = 'public'): Promise<ViewInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT c.relname::text AS name, c.relkind = 'm' AS materialized, pg_get_viewdef(c.oid, true) AS definition
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('v', 'm')
      ORDER BY c.relname`,
    schema,
  );
  return rows.map((row) => ({ name: String(row.name), materialized: row.materialized === true, definition: String(row.definition).trim() }));
}

export interface IndexInfo {
  table: string;
  name: string;
  unique: boolean;
  /** True for the index behind a primary key. */
  primary: boolean;
  /** True when a primary key or unique constraint owns this index, so it is managed through the constraint. */
  backsConstraint: boolean;
  /** 'btree', 'hash', 'gin', ... */
  method: string;
  /** The plain columns, in order. An expression index lists only its plain columns. */
  columns: string[];
  /** The full CREATE INDEX statement. */
  definition: string;
}

export async function readIndexes(query: QueryFn, schema = 'public'): Promise<IndexInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT t.relname::text AS table_name,
            i.relname::text AS name,
            ix.indisunique AS is_unique,
            ix.indisprimary AS is_primary,
            EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = ix.indexrelid AND k.contype IN ('p', 'u')) AS backs_constraint,
            am.amname::text AS method,
            ARRAY(SELECT a.attname::text
                    FROM unnest(ix.indkey::int2[]) WITH ORDINALITY u(attnum, position)
                    JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = u.attnum
                   WHERE u.attnum > 0
                   ORDER BY u.position) AS columns,
            pg_get_indexdef(ix.indexrelid) AS definition
       FROM pg_index ix
       JOIN pg_class i ON i.oid = ix.indexrelid
       JOIN pg_class t ON t.oid = ix.indrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       JOIN pg_am am ON am.oid = i.relam
      WHERE n.nspname = $1 AND t.relkind IN ('r', 'p', 'm')
      ORDER BY t.relname, i.relname`,
    schema,
  );
  return rows.map((row) => ({
    table: String(row.table_name),
    name: String(row.name),
    unique: row.is_unique === true,
    primary: row.is_primary === true,
    backsConstraint: row.backs_constraint === true,
    method: String(row.method),
    columns: row.columns as string[],
    definition: String(row.definition),
  }));
}

export interface CheckInfo {
  table: string;
  name: string;
  /** For example `CHECK ((age >= 0))`. */
  definition: string;
}

export async function readChecks(query: QueryFn, schema = 'public'): Promise<CheckInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT t.relname::text AS table_name, k.conname::text AS name, pg_get_constraintdef(k.oid, true) AS definition
       FROM pg_constraint k
       JOIN pg_class t ON t.oid = k.conrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = $1 AND k.contype = 'c' AND t.relkind IN ('r', 'p')
      ORDER BY t.relname, k.conname`,
    schema,
  );
  return rows.map((row) => ({ table: String(row.table_name), name: String(row.name), definition: String(row.definition) }));
}

export interface EnumInfo {
  name: string;
  values: string[];
}

export async function readEnums(query: QueryFn, schema = 'public'): Promise<EnumInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT t.typname::text AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
       FROM pg_type t
       JOIN pg_enum e ON e.enumtypid = t.oid
       JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = $1
      GROUP BY t.typname
      ORDER BY t.typname`,
    schema,
  );
  return rows.map((row) => ({ name: String(row.name), values: row.labels as string[] }));
}

export interface CommentInfo {
  table: string;
  /** Null for a comment on the table itself. */
  column: string | null;
  comment: string;
}

export async function readComments(query: QueryFn, schema = 'public'): Promise<CommentInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT c.relname::text AS table_name, a.attname::text AS column_name, d.description AS comment
       FROM pg_description d
       JOIN pg_class c ON c.oid = d.objoid AND d.classoid = 'pg_class'::regclass
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.objsubid AND d.objsubid > 0
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm')
      ORDER BY c.relname, d.objsubid`,
    schema,
  );
  return rows.map((row) => ({
    table: String(row.table_name),
    column: row.column_name === null ? null : String(row.column_name),
    comment: String(row.comment),
  }));
}

export interface PartitionedTableInfo {
  name: string;
  /** For example `RANGE (created_at)`. */
  key: string;
  partitions: string[];
}

export async function readPartitionedTables(query: QueryFn, schema = 'public'): Promise<PartitionedTableInfo[]> {
  const rows = await schemaOf(
    query,
    `SELECT p.relname::text AS name,
            pg_get_partkeydef(p.oid) AS key,
            ARRAY(SELECT c.relname::text
                    FROM pg_inherits i
                    JOIN pg_class c ON c.oid = i.inhrelid
                   WHERE i.inhparent = p.oid
                   ORDER BY c.relname) AS partitions
       FROM pg_class p
       JOIN pg_namespace n ON n.oid = p.relnamespace
      WHERE n.nspname = $1 AND p.relkind = 'p'
      ORDER BY p.relname`,
    schema,
  );
  return rows.map((row) => ({ name: String(row.name), key: String(row.key), partitions: row.partitions as string[] }));
}

// ---------------------------------------------------------------------------
// Everything at once
// ---------------------------------------------------------------------------

export interface DatabaseDescription {
  schema: string;
  /** The same model introspect() returns. */
  model: SchemaModel;
  views: ViewInfo[];
  indexes: IndexInfo[];
  checks: CheckInfo[];
  enums: EnumInfo[];
  comments: CommentInfo[];
  partitionedTables: PartitionedTableInfo[];
  stats: TableStats[];
}

/** Everything this file can read about one schema, in one object. Row counts are estimates unless you use readTableStats yourself. */
export async function describeDatabase(query: QueryFn, schema = 'public'): Promise<DatabaseDescription> {
  return {
    schema,
    model: await introspect(query, schema),
    views: await readViews(query, schema),
    indexes: await readIndexes(query, schema),
    checks: await readChecks(query, schema),
    enums: await readEnums(query, schema),
    comments: await readComments(query, schema),
    partitionedTables: await readPartitionedTables(query, schema),
    stats: await readTableStats(query, schema),
  };
}
