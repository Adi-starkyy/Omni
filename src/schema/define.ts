// defineTable(): checks a table definition and returns it unchanged.

import { ValidationError } from '../errors/index.js';
import { autoClause, isFieldType } from '../sql/ddl.js';
import { quoteName, toSnakeCase } from '../sql/names.js';
import type { Table } from './table.js';

const FIELD_SETTINGS = ['type', 'primary', 'required', 'requiredOnCreate', 'unique', 'default', 'auto', 'refersTo', 'column'];

/**
 * Returns the same object it was given, with its exact type kept.
 * The `const` in `<const T>` has the same effect as writing `as const`
 * yourself, so field types like 'text' are not widened to `string`.
 */
export function defineTable<const T extends Table>(table: T): T {
  checkTable(table);
  return table;
}

/** The name of the primary key field, or undefined. */
export function primaryKeyOf(table: Table): string | undefined {
  return Object.keys(table.fields).find((name) => table.fields[name].primary);
}

// Catches mistakes at definition time with a plain-English message.
function checkTable(table: Table): void {
  const fail = (message: string, field?: string): never => {
    throw new ValidationError(message, { table: String(table?.name), fields: field ? [field] : undefined });
  };

  if (table === null || typeof table !== 'object') throw new ValidationError('defineTable needs an object.');
  quoteName(table.name);
  const fieldNames = Object.keys(table.fields ?? {});
  if (fieldNames.length === 0) fail(`Table "${table.name}" needs at least one field.`);

  const columns = new Set<string>();
  let primaryCount = 0;

  for (const name of fieldNames) {
    const field = table.fields[name];
    quoteName(name);
    if (name === 'or') fail(`Table "${table.name}" cannot have a field called "or" because "or" is used in where.`, name);
    if (!isFieldType(field?.type)) fail(`Field "${table.name}.${name}" has an unknown type "${String(field?.type)}".`, name);

    for (const setting of Object.keys(field)) {
      if (!FIELD_SETTINGS.includes(setting)) {
        fail(`Field "${table.name}.${name}" has an unknown setting "${setting}". Allowed: ${FIELD_SETTINGS.join(', ')}.`, name);
      }
    }

    const column = field.column ?? name;
    quoteName(column);
    const snake = field.column ?? toSnakeCase(name);
    if (columns.has(snake)) fail(`Two fields of "${table.name}" use the column "${snake}".`, name);
    columns.add(snake);

    if (field.primary) primaryCount++;
    if (field.auto) {
      autoClause(table.name, name, field); // throws if this type cannot be auto
      if (field.default !== undefined) fail(`Field "${table.name}.${name}" cannot have both "auto" and "default".`, name);
      if (field.requiredOnCreate) fail(`Field "${table.name}.${name}" cannot be both "auto" and "requiredOnCreate".`, name);
    }
    if (field.refersTo !== undefined && !/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(field.refersTo)) {
      fail(`Field "${table.name}.${name}": refersTo must look like 'table.field', for example 'users.id'.`, name);
    }
  }
  if (primaryCount > 1) fail(`Table "${table.name}" has more than one primary key. Only one is supported.`);

  for (const kind of ['hasMany', 'belongsTo'] as const) {
    for (const [relationName, relation] of Object.entries(table[kind] ?? {})) {
      if (Object.hasOwn(table.fields, relationName)) {
        fail(`The relation "${relationName}" on "${table.name}" has the same name as a field.`);
      }
      if (typeof relation?.table !== 'string' || typeof relation?.key !== 'string') {
        fail(`The relation "${table.name}.${relationName}" must look like { table: '...', key: '...' }.`);
      }
    }
  }
  const both = Object.keys(table.hasMany ?? {}).filter((n) => Object.hasOwn(table.belongsTo ?? {}, n));
  if (both.length) fail(`"${both[0]}" is used in both hasMany and belongsTo on "${table.name}".`);
}
