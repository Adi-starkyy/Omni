// Small questions about a table's keys. Shared by the checker, the SQL builders and the client.

import type { Table } from './table.js';

/** The name of the single-field primary key, or undefined (also undefined for a composite key). */
export function primaryKeyOf(table: Table): string | undefined {
  return Object.keys(table.fields).find((name) => table.fields[name].primary);
}

/** Every field of the primary key: one for `primary: true`, two or more for `primaryKey`, none if there is no key. */
export function primaryKeyFields(table: Table): string[] {
  if (table.primaryKey && table.primaryKey.length > 0) return [...table.primaryKey];
  const single = primaryKeyOf(table);
  return single ? [single] : [];
}

/** Is this field part of the primary key (single or composite)? Key fields can never be null. */
export function isKeyField(table: Table, name: string): boolean {
  return table.fields[name]?.primary === true || (table.primaryKey?.includes(name) ?? false);
}

/** Same fields, ignoring order. */
export function sameFields(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name) => b.includes(name));
}

/** Every combination of fields that the table guarantees to be unique. */
export function uniqueKeysOf(table: Table): string[][] {
  const keys: string[][] = [];
  const primary = primaryKeyFields(table);
  if (primary.length > 0) keys.push(primary);
  for (const [name, field] of Object.entries(table.fields)) if (field.unique) keys.push([name]);
  for (const combo of table.unique ?? []) keys.push([...combo]);
  return keys;
}
