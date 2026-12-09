// INSERT statements, including splitting huge inputs under PostgreSQL's parameter limit.

import { ValidationError } from '../errors/index.js';
import type { Field, Table } from '../schema/table.js';
import { columnOf, getField, quoteName, selectList, toParam } from './names.js';
import { MAX_PARAMS, type Built } from './types.js';


/** Must the caller provide this field when adding a record? */
function mustProvide(field: Field): boolean {
  // requiredOnCreate always means "give me a value", even though the column allows NULL.
  if (field.requiredOnCreate) return true;
  if (field.auto || field.default !== undefined) return false;
  return Boolean(field.required || field.primary);
}

/** Check one record before it goes anywhere near the database. */
function checkNewRecord(table: Table, record: unknown, position: string): void {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new ValidationError(`Cannot add to "${table.name}": ${position} is not an object.`, { table: table.name });
  }
  const given = record as Record<string, unknown>;
  for (const name of Object.keys(given)) getField(table, name);

  for (const [name, field] of Object.entries(table.fields)) {
    if (!mustProvide(field)) continue;
    if (given[name] === undefined || given[name] === null) {
      const why = field.requiredOnCreate
        ? 'it is marked requiredOnCreate, so every new record must give it a value'
        : 'it is required';
      throw new ValidationError(`Cannot add to "${table.name}": the field "${name}" is missing in ${position} (${why}).`, {
        table: table.name,
        fields: [name],
      });
    }
  }
}

/** One INSERT statement for these records. For huge inputs use buildAddBatches(). */
export function buildAdd(table: Table, records: Record<string, unknown>[]): Built {
  if (!Array.isArray(records) || records.length === 0) {
    throw new ValidationError(`Cannot add to "${table.name}": addMany needs at least one record, but got an empty list.`, {
      table: table.name,
    });
  }
  records.forEach((record, i) => checkNewRecord(table, record, records.length === 1 ? 'the record' : `record ${i + 1}`));

  // Columns = every field that at least one record gives a value for (in table order).
  let names = Object.keys(table.fields).filter((name) => records.some((r) => r[name] !== undefined));
  // If nobody gave anything, name one column and let every row use its DEFAULT.
  if (names.length === 0) names = [Object.keys(table.fields)[0]];

  const params: unknown[] = [];
  const rows = records.map((record) => {
    const cells = names.map((name) => {
      const value = record[name];
      if (value === undefined) return 'DEFAULT'; // let the database fill it in
      params.push(toParam(table.fields[name], value));
      return `$${params.length}`;
    });
    return `(${cells.join(', ')})`;
  });

  const columns = names.map((name) => quoteName(columnOf(table, name))).join(', ');
  const sql = `INSERT INTO ${quoteName(table.name)} (${columns}) VALUES ${rows.join(', ')} RETURNING ${selectList(table)}`;
  return { sql, params };
}

/** Split a big list of records into several INSERTs that each stay under the parameter limit. */
export function buildAddBatches(table: Table, records: Record<string, unknown>[], maxParams = MAX_PARAMS): Built[] {
  if (!Array.isArray(records) || records.length === 0) return [buildAdd(table, records)]; // throws the clear error
  records.forEach((record, i) => checkNewRecord(table, record, `record ${i + 1}`));

  // Worst case, every row binds one parameter per column.
  const columnCount = Math.max(1, Object.keys(table.fields).filter((n) => records.some((r) => r[n] !== undefined)).length);
  const rowsPerBatch = Math.max(1, Math.floor(maxParams / columnCount));

  const batches: Built[] = [];
  for (let start = 0; start < records.length; start += rowsPerBatch) {
    batches.push(buildAdd(table, records.slice(start, start + rowsPerBatch)));
  }
  return batches;
}
