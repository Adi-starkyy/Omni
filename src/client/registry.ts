// Checks done once at connect(), so mistakes show up there instead of in the middle of a query.

import { primaryKeyOf } from '../schema/define.js';
import type { Table } from '../schema/table.js';
import { ValidationError } from '../errors/index.js';

// Everything db has besides the tables. A table with one of these names would hide the method.
const RESERVED = ['sql', 'createTables', 'dropTables', 'transaction', 'close'];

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
    for (const field of Object.values(table.fields)) {
      const target = field.refersTo ? tables.find((t) => t.name === field.refersTo!.split('.')[0]) : undefined;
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
        if (!primaryKeyOf(kind === 'hasMany' ? table : other)) {
          throw new ValidationError(`The relation "${label}" needs a primary key on "${(kind === 'hasMany' ? table : other).name}".`);
        }
      }
    }
  }
}
