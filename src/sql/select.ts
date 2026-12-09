// SELECT statements: list and count.

import { ValidationError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { columnOf, getField, quoteName, selectList } from './names.js';
import type { Built, CountOptions, Direction, ListOptions, SortInput } from './types.js';
import { buildWhere } from './where.js';

function buildOrderBy(table: Table, sort: SortInput | undefined): string {
  if (sort === undefined) return '';
  // ['age', 'asc'] is one pair; [['age','asc'], ['name','asc']] is a list of pairs.
  const pairs = typeof sort[0] === 'string' ? [sort as [string, Direction]] : (sort as [string, Direction][]);
  return pairs
    .map(([name, direction]) => {
      getField(table, name);
      const lower = typeof direction === 'string' ? direction.toLowerCase() : direction;
      if (lower !== 'asc' && lower !== 'desc') {
        throw new ValidationError(`Sort direction for "${table.name}.${String(name)}" must be 'asc' or 'desc'.`, { table: table.name });
      }
      return `${quoteName(columnOf(table, name))} ${lower.toUpperCase()}`;
    })
    .join(', ');
}

function checkCount(table: Table, label: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(`"${label}" for "${table.name}" must be a whole number, 0 or more.`, { table: table.name });
  }
  return value;
}

export function buildList(table: Table, options: ListOptions = {}): Built {
  const where = buildWhere(table, options.where);
  const params = [...where.params];
  let sql = `SELECT ${selectList(table)} FROM ${quoteName(table.name)}`;
  if (where.sql) sql += ` WHERE ${where.sql}`;

  const orderBy = buildOrderBy(table, options.sort);
  if (orderBy) sql += ` ORDER BY ${orderBy}`;

  if (options.take !== undefined) {
    params.push(checkCount(table, 'take', options.take));
    sql += ` LIMIT $${params.length}`;
  }
  if (options.skip !== undefined) {
    params.push(checkCount(table, 'skip', options.skip));
    sql += ` OFFSET $${params.length}`;
  }
  return { sql, params };
}

export function buildCount(table: Table, options: CountOptions = {}): Built {
  const where = buildWhere(table, options.where);
  const sql = `SELECT COUNT(*) AS "count" FROM ${quoteName(table.name)}` + (where.sql ? ` WHERE ${where.sql}` : '');
  return { sql, params: where.params };
}
