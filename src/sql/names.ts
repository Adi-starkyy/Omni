// Names and small helpers shared by every builder.
// quoteName is the ONE place a name becomes part of SQL.

import { ValidationError } from '../errors/index.js';
import type { Field, Table } from '../schema/table.js';

const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** The ONE place a name becomes part of SQL: check it, then double-quote it. */
export function quoteName(name: string): string {
  if (typeof name !== 'string' || !SAFE_NAME.test(name)) {
    throw new ValidationError(
      `"${String(name)}" is not a safe table or column name. ` +
        `Use letters, digits and underscores only, start with a letter or underscore, and keep it under 64 characters.`,
    );
  }
  return `"${name}"`;
}

/** createdAt -> created_at, userID -> user_id */
export function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

/** The database column for a field: `column` if given, otherwise snake_case. */
export function columnOf(table: Table, fieldName: string): string {
  return table.fields[fieldName]?.column ?? toSnakeCase(fieldName);
}

/** Look up a field by name. Throws if it is not a real field of this table. */
export function getField(table: Table, name: unknown): Field {
  // hasOwn matters: it stops names like "constructor" or "__proto__" from passing.
  if (typeof name === 'string' && Object.hasOwn(table.fields, name)) {
    return table.fields[name];
  }
  throw new ValidationError(
    `Table "${table.name}" has no field called "${String(name)}". ` +
      `Its fields are: ${Object.keys(table.fields).join(', ')}.`,
    { table: table.name },
  );
}

/** `"created_at" AS "createdAt"`, so rows come back with field names. */
export function selectList(table: Table): string {
  return Object.keys(table.fields)
    .map((field) => {
      const column = columnOf(table, field);
      return column === field ? quoteName(column) : `${quoteName(column)} AS ${quoteName(field)}`;
    })
    .join(', ');
}

/** Turn a JS value into a bound parameter. JSON columns need JSON text (pg would turn arrays into PG arrays). */
export function toParam(field: Field, value: unknown): unknown {
  if (field.type === 'json' && value !== null && value !== undefined) return JSON.stringify(value);
  return value;
}
