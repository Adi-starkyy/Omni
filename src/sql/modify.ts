// UPDATE and DELETE, with the "no condition, no deal" safety check.

import { UnsafeOperationError, ValidationError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { columnOf, getField, quoteName, selectList, toParam } from './names.js';
import type { Built, ChangeOptions, RemoveOptions } from './types.js';
import { buildWhere, isEmptyWhere } from './where.js';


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
    params.push(toParam(field, value));
    return `${quoteName(columnOf(table, name))} = $${params.length}`;
  });

  // The where placeholders continue after the set placeholders.
  const where = buildWhere(table, options.where, params.length);
  params.push(...where.params);

  let sql = `UPDATE ${quoteName(table.name)} SET ${assignments.join(', ')}`;
  if (where.sql) sql += ` WHERE ${where.sql}`;
  sql += ` RETURNING ${selectList(table)}`;
  return { sql, params };
}

export function buildRemove(table: Table, options: RemoveOptions): Built {
  checkNotEverything(table, 'remove', options);
  const where = buildWhere(table, options.where);
  const sql = `DELETE FROM ${quoteName(table.name)}` + (where.sql ? ` WHERE ${where.sql}` : '');
  return { sql, params: where.params };
}
