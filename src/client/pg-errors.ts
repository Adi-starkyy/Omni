import { CheckError, ForeignKeyError, NotNullError, QueryError, SafeORMError, UniqueError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { columnOf, describeRule } from '../sql/index.js';

// ---------------------------------------------------------------------------
// PostgreSQL errors -> SafeORM errors
// ---------------------------------------------------------------------------

interface PgError {
  code?: string;
  table?: string;
  column?: string;
  detail?: string;
  constraint?: string;
  message?: string;
}

export function translateError(error: unknown, tables: Table[]): Error {
  if (error instanceof SafeORMError) return error;

  const e = (error ?? {}) as PgError;
  const tableName = e.table ?? 'a table';
  const table = tables.find((t) => t.name === e.table);
  // Show the field name the developer wrote (userId), not the column name (user_id).
  const fieldFor = (column: string) => (table ? Object.keys(table.fields).find((f) => columnOf(table, f) === column) : undefined) ?? column;
  const options = (fields?: string[]) => ({ cause: error, table: e.table, fields });

  switch (e.code) {
    case '23505': {
      const fields = keyColumns(e.detail).map(fieldFor);
      const which = fields.length ? `"${fields.join('", "')}"` : 'a unique field';
      return new UniqueError(`Cannot save to "${tableName}": another record already has the same value for ${which}.`, options(fields));
    }
    case '23502': {
      const field = e.column ? fieldFor(e.column) : undefined;
      return new NotNullError(
        `Cannot save to "${tableName}": ${field ? `"${field}"` : 'a field'} cannot be empty (null).`,
        options(field ? [field] : undefined),
      );
    }
    case '23503': {
      if (e.detail?.includes('is not present in table')) {
        const fields = keyColumns(e.detail).map(fieldFor);
        const target = /is not present in table "([^"]+)"/.exec(e.detail)?.[1] ?? 'the other table';
        return new ForeignKeyError(
          `Cannot save to "${tableName}": ${fields.length ? `"${fields.join('", "')}"` : 'a field'} points to a record in "${target}" that does not exist.`,
          options(fields),
        );
      }
      // Deleting or changing a record that other records still point at.
      const parent = /on table "([^"]+)"/.exec(e.message ?? '')?.[1] ?? 'a table';
      return new ForeignKeyError(
        `Cannot delete or change a record in "${parent}": records in "${tableName}" still refer to it.`,
        options(),
      );
    }
    case '23514': {
      // PostgreSQL names a column's CHECK rule "<table>_<column>_check".
      const field = table && Object.keys(table.fields).find((f) => e.constraint === `${table.name}_${columnOf(table, f)}_check`);
      const rule = table && field ? describeRule(table.fields[field]) : '';
      return new CheckError(
        field ? `Cannot save to "${tableName}": "${field}" must be ${rule}.` : `Cannot save to "${tableName}": a value breaks a rule (${e.constraint ?? 'check'}).`,
        options(field ? [field] : undefined),
      );
    }
    default:
      return new QueryError(`The database could not run the query: ${e.message || e.code || String(error)}`, options());
  }
}

// "Key (user_id)=(abc) is not present..." -> ['user_id']
function keyColumns(detail: string | undefined): string[] {
  const match = /^Key \((.+?)\)=\(/.exec(detail ?? '');
  return match ? match[1].split(', ') : [];
}
