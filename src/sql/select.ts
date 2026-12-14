// SELECT statements: list and count.

import { ValidationError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { checkFieldList, columnOf, getField, quoteName, selectList } from './names.js';
import type { Built, CountOptions, Direction, ListOptions, SortInput } from './types.js';
import { buildWhere } from './where.js';

const LOCKS = { update: 'FOR UPDATE', share: 'FOR SHARE' } as const;

/** Turns a sort name into the SQL that sorts by it. Throws if that name may not be sorted by. */
type ResolveSortName = (name: string) => string;

function fieldColumn(table: Table): ResolveSortName {
  return (name) => {
    getField(table, name);
    return quoteName(columnOf(table, name));
  };
}

/** `ORDER BY` text, without the keywords. Also used by aggregate, which sorts by result names too. */
export function buildOrderBy(table: Table, sort: SortInput | undefined, resolve: ResolveSortName = fieldColumn(table)): string {
  if (sort === undefined) return '';
  // ['age', 'asc'] is one pair; [['age','asc'], ['name','asc']] is a list of pairs.
  const pairs = typeof sort[0] === 'string' ? [sort as [string, Direction]] : (sort as [string, Direction][]);
  return pairs
    .map(([name, direction]) => {
      const column = resolve(name);
      const lower = typeof direction === 'string' ? direction.toLowerCase() : direction;
      if (lower !== 'asc' && lower !== 'desc') {
        throw new ValidationError(`Sort direction for "${table.name}.${String(name)}" must be 'asc' or 'desc'.`, { table: table.name });
      }
      return `${column} ${lower.toUpperCase()}`;
    })
    .join(', ');
}

export function checkCount(table: Table, label: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(`"${label}" for "${table.name}" must be a whole number, 0 or more.`, { table: table.name });
  }
  return value;
}

export function buildList(table: Table, options: ListOptions = {}): Built {
  const { select, distinct, lock } = options;
  if (distinct !== undefined && typeof distinct !== 'boolean') {
    throw new ValidationError(`"distinct" for "${table.name}" must be true or false.`, { table: table.name });
  }
  if (lock !== undefined && (typeof lock !== 'string' || !Object.hasOwn(LOCKS, lock))) {
    throw new ValidationError(`"lock" for "${table.name}" must be 'update' or 'share'.`, { table: table.name });
  }
  if (lock !== undefined && distinct) {
    throw new ValidationError(`"${table.name}": a locked query cannot also be distinct. PostgreSQL does not allow it.`, { table: table.name });
  }

  const chosen = select === undefined ? undefined : checkFieldList(table, 'select', select);
  const where = buildWhere(table, options.where);
  const params = [...where.params];
  let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${selectList(table, chosen)} FROM ${quoteName(table.name)}`;
  if (where.sql) sql += ` WHERE ${where.sql}`;

  // SELECT DISTINCT can only sort by columns it returns.
  const resolve = distinct && chosen ? sortWithin(table, chosen) : undefined;
  const orderBy = buildOrderBy(table, options.sort, resolve);
  if (orderBy) sql += ` ORDER BY ${orderBy}`;

  if (options.take !== undefined) {
    params.push(checkCount(table, 'take', options.take));
    sql += ` LIMIT $${params.length}`;
  }
  if (options.skip !== undefined) {
    params.push(checkCount(table, 'skip', options.skip));
    sql += ` OFFSET $${params.length}`;
  }
  if (lock !== undefined) sql += ` ${LOCKS[lock]}`;
  return { sql, params };
}

function sortWithin(table: Table, chosen: string[]): ResolveSortName {
  const plain = fieldColumn(table);
  return (name) => {
    const column = plain(name);
    if (!chosen.includes(name)) {
      throw new ValidationError(
        `"${table.name}": with distinct you can only sort by selected fields, and "${name}" is not selected.`,
        { table: table.name, fields: [name] },
      );
    }
    return column;
  };
}

export function buildCount(table: Table, options: CountOptions = {}): Built {
  const where = buildWhere(table, options.where);
  const sql = `SELECT COUNT(*) AS "count" FROM ${quoteName(table.name)}` + (where.sql ? ` WHERE ${where.sql}` : '');
  return { sql, params: where.params };
}
