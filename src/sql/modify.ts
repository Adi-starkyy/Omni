// UPDATE and DELETE, with the "no condition, no deal" safety check.

import { UnsafeOperationError, ValidationError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { columnOf, getField, quoteName, selectList, toParam } from './names.js';
import type { Built, ChangeOptions, RemoveOptions, TruncateOptions } from './types.js';
import { buildWhere, isEmptyWhere } from './where.js';


const NUMERIC_TYPES = ['smallint', 'integer', 'bigint', 'decimal', 'real', 'double'];
const NUMBER_TEXT = /^-?\d+(\.\d+)?$/;

/** `{ increment: 1 }` or `{ decrement: 1 }` on a number field, as the sign and amount. Null for a plain value. */
function deltaOf(table: Table, name: string, type: string, value: unknown): { sign: '+' | '-'; amount: number | string } | null {
  // A list field is replaced as a whole, so its new value (an array) is not an increment.
  if (!NUMERIC_TYPES.includes(type) || table.fields[name].array || value === null || typeof value !== 'object') return null;
  const keys = Object.keys(value);
  const key = keys[0];
  if (keys.length !== 1 || (key !== 'increment' && key !== 'decrement')) {
    throw new ValidationError(`Cannot change "${table.name}.${name}": use a number, or { increment: n } / { decrement: n }.`, {
      table: table.name,
      fields: [name],
    });
  }
  const amount = (value as Record<string, unknown>)[key];
  const valid =
    typeof amount === 'number'
      ? type === 'integer' || type === 'smallint' || type === 'bigint'
        ? Number.isSafeInteger(amount)
        : Number.isFinite(amount)
      : typeof amount === 'string' && NUMBER_TEXT.test(amount);
  if (!valid) {
    throw new ValidationError(`Cannot change "${table.name}.${name}": "${key}" needs a number${type === 'integer' || type === 'smallint' ? ' without decimals' : ''}.`, {
      table: table.name,
      fields: [name],
    });
  }
  return { sign: key === 'increment' ? '+' : '-', amount: amount as number | string };
}

/** The safety check shared by change and remove. */
function checkNotEverything(table: Table, action: string, options: RemoveOptions): void {
  const noCondition = isEmptyWhere(options.where);
  if (options.everything === true) {
    if (!noCondition) {
      throw new ValidationError(`${action} on "${table.name}": pass either "where" or "everything: true", not both.`, {
        table: table.name,
      });
    }
    return;
  }
  if (noCondition) {
    throw new UnsafeOperationError(
      `Refusing to ${action} every row in "${table.name}" because no "where" was given. ` +
        `If you really mean every row, pass { everything: true }.`,
      { table: table.name },
    );
  }
}

export function buildChange(table: Table, options: ChangeOptions): Built {
  checkNotEverything(table, 'change', options);

  const set = options.set;
  if (set === null || typeof set !== 'object' || Object.keys(set).length === 0) {
    throw new ValidationError(`Cannot change "${table.name}": "set" must list at least one field.`, { table: table.name });
  }

  const params: unknown[] = [];
  const assignments = Object.entries(set).map(([name, value]) => {
    const field = getField(table, name);
    if (value === undefined) {
      throw new ValidationError(`Cannot change "${table.name}.${name}": the value is undefined. Use null to clear it.`, {
        table: table.name,
        fields: [name],
      });
    }
    const column = quoteName(columnOf(table, name));
    const delta = deltaOf(table, name, field.type, value);
    if (delta) {
      params.push(delta.amount);
      return `${column} = ${column} ${delta.sign} $${params.length}`; // done in the database, so two changes at once cannot overwrite each other
    }
    params.push(toParam(field, value));
    return `${column} = $${params.length}`;
  });

  // The where placeholders continue after the set placeholders.
  const where = buildWhere(table, options.where, params.length);
  params.push(...where.params);

  let sql = `UPDATE ${quoteName(table.name)} SET ${assignments.join(', ')}`;
  if (where.sql) sql += ` WHERE ${where.sql}`;
  sql += ` RETURNING ${selectList(table)}`;
  return { sql, params };
}

/** TRUNCATE empties the whole table at once, so it always needs `everything: true`. */
export function buildTruncate(table: Table, options: TruncateOptions): Built {
  if (options?.everything !== true) {
    throw new UnsafeOperationError(
      `Refusing to truncate "${table.name}" without { everything: true }. Truncate deletes every row.`,
      { table: table.name },
    );
  }
  let sql = `TRUNCATE TABLE ${quoteName(table.name)}`;
  if (options.restartIdentity === true) sql += ' RESTART IDENTITY';
  if (options.cascade === true) sql += ' CASCADE';
  return { sql, params: [] };
}

export function buildRemove(table: Table, options: RemoveOptions): Built {
  checkNotEverything(table, 'remove', options);
  const where = buildWhere(table, options.where);
  const sql = `DELETE FROM ${quoteName(table.name)}` + (where.sql ? ` WHERE ${where.sql}` : '');
  return { sql, params: where.params };
}
