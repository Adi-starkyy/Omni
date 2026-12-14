// Checks done once at connect(), so mistakes show up there instead of in the middle of a query.

import { primaryKeyFields, primaryKeyOf, sameFields, uniqueKeysOf } from '../schema/keys.js';
import type { Table } from '../schema/table.js';
import { ValidationError } from '../errors/index.js';

// Everything db has besides the tables. A table with one of these names would hide the method.
const RESERVED = ['sql', 'createTables', 'dropTables', 'transaction', 'close'];

// The tables a table has to be created after: the ones its foreign keys point at.
function referencedTableNames(table: Table): string[] {
  const names = Object.values(table.fields).flatMap((field) => (field.refersTo ? [field.refersTo.split('.')[0]] : []));
  return [...names, ...(table.foreignKeys ?? []).map((key) => key.refTable)];
}

// `createTables()` and `dropTables()` are only for tests and demos. Real schema
// changes will use the future migration engine, which compares these
// definitions with the live database and previews the SQL first.
export function sortByReferences(tables: Table[]): Table[] {
  const sorted: Table[] = [];
  const state = new Map<Table, 'visiting' | 'done'>();
  const visit = (table: Table) => {
    if (state.get(table) === 'done') return;
    if (state.get(table) === 'visiting') throw new ValidationError(`The tables refer to each other in a circle at "${table.name}".`);
    state.set(table, 'visiting');
    for (const name of referencedTableNames(table)) {
      const target = tables.find((t) => t.name === name);
      if (target && target !== table) visit(target);
    }
    state.set(table, 'done');
    sorted.push(table);
  };
  tables.forEach(visit);
  return sorted;
}

// Check the registered tables once, so mistakes show up at connect() instead of in the middle of a query.
export function checkRegistry(tables: Record<string, Table>): void {
  const names = new Set<string>();
  for (const [key, table] of Object.entries(tables)) {
    if (RESERVED.includes(key)) throw new ValidationError(`A table cannot be registered as "${key}" because db.${key} is already a method.`);
    if (names.has(table.name)) throw new ValidationError(`Two registered tables are both named "${table.name}".`);
    names.add(table.name);
  }
  const byName = new Map(Object.values(tables).map((t) => [t.name, t]));
  for (const table of byName.values()) {
    checkRelations(table, byName);
    checkForeignKeys(table, byName);
  }
}

function checkRelations(table: Table, byName: Map<string, Table>): void {
  for (const kind of ['hasMany', 'belongsTo'] as const) {
    for (const [relationName, relation] of Object.entries(table[kind] ?? {})) {
      const label = `${table.name}.${relationName}`;
      const other = byName.get(relation.table);
      if (!other) throw new ValidationError(`The relation "${label}" points at table "${relation.table}", which is not registered in connect().`);
      // hasMany: the key lives on the other table. belongsTo: the key lives on this table.
      const owner = kind === 'hasMany' ? other : table;
      if (!Object.hasOwn(owner.fields, relation.key)) {
        throw new ValidationError(`The relation "${label}" uses the key "${relation.key}", but "${owner.name}" has no such field.`);
      }
      const parent = kind === 'hasMany' ? table : other;
      if (!primaryKeyOf(parent)) {
        const why = primaryKeyFields(parent).length > 0 ? 'a primary key made of a single field (relations do not support composite keys)' : 'a primary key';
        throw new ValidationError(`The relation "${label}" needs ${why} on "${parent.name}".`);
      }
    }
  }
}

// Multi-field foreign keys: the other table must be registered, the types must match, and the
// other side must be its primary key or a unique rule (otherwise PostgreSQL refuses it later).
function checkForeignKeys(table: Table, byName: Map<string, Table>): void {
  (table.foreignKeys ?? []).forEach((key, i) => {
    const label = `foreignKeys[${i}] of "${table.name}"`;
    const other = byName.get(key.refTable);
    if (!other) throw new ValidationError(`${label} points at table "${key.refTable}", which is not registered in connect().`, { table: table.name });

    key.refFields.forEach((refField, position) => {
      if (!Object.hasOwn(other.fields, refField)) {
        throw new ValidationError(`${label} points at "${other.name}.${refField}", but that field does not exist.`, { table: table.name });
      }
      const own = key.fields[position];
      if (table.fields[own].type !== other.fields[refField].type) {
        throw new ValidationError(
          `${label}: "${own}" is ${table.fields[own].type}, but "${other.name}.${refField}" is ${other.fields[refField].type}. The types must match.`,
          { table: table.name, fields: [own] },
        );
      }
    });

    if (!uniqueKeysOf(other).some((unique) => sameFields(unique, key.refFields))) {
      throw new ValidationError(
        `${label} points at [${key.refFields.join(', ')}] of "${other.name}", which is not its primary key or a unique rule. A foreign key needs one of those.`,
        { table: table.name },
      );
    }
  });
}
