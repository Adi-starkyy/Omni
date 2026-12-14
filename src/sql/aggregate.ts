// Totals and averages, optionally per group: SELECT status, SUM(total) ... GROUP BY status.

import { ValidationError } from '../errors/index.js';
import type { FieldType, Table } from '../schema/table.js';
import { checkFieldList, columnOf, getField, quoteName, selectList } from './names.js';
import { buildOrderBy, checkCount } from './select.js';
import type { AggregateOptions, AggregateSpec, Built } from './types.js';
import { buildWhere } from './where.js';

export const AGGREGATE_FUNCTIONS = ['count', 'sum', 'avg', 'min', 'max'] as const;
type AggregateFunction = (typeof AGGREGATE_FUNCTIONS)[number];

// sum and avg of these give exact text results. real and double are left out: PostgreSQL returns them as floats.
const NUMBERS: FieldType[] = ['smallint', 'integer', 'bigint', 'decimal'];
const ORDERED: FieldType[] = [...NUMBERS, 'real', 'double', 'text', 'timestamp', 'datetime', 'date', 'time'];

/** The SQL for one calculation, such as SUM("total"). */
function calculation(table: Table, name: string, spec: AggregateSpec): string {
  const form = `a calculation like ['count'] or ['sum', field] (functions: ${AGGREGATE_FUNCTIONS.join(', ')})`;
  if (!Array.isArray(spec) || spec.length < 1 || spec.length > 2 || !(AGGREGATE_FUNCTIONS as readonly unknown[]).includes(spec[0])) {
    throw new ValidationError(`"${name}" in aggregate on "${table.name}" must be ${form}.`, { table: table.name });
  }
  const fn = spec[0] as AggregateFunction;
  if (spec.length === 1) {
    if (fn === 'count') return 'COUNT(*)';
    throw new ValidationError(`"${name}" in aggregate on "${table.name}": "${fn}" needs a field, like ['${fn}', field].`, { table: table.name });
  }

  const field = getField(table, spec[1]);
  const allowed = fn === 'sum' || fn === 'avg' ? NUMBERS : fn === 'count' ? undefined : ORDERED;
  if (allowed && !allowed.includes(field.type)) {
    throw new ValidationError(
      `"${name}" in aggregate on "${table.name}": "${fn}" does not work on "${spec[1]}" (a ${field.type} field). It works on: ${allowed.join(', ')}.`,
      { table: table.name, fields: [String(spec[1])] },
    );
  }
  return `${fn.toUpperCase()}(${quoteName(columnOf(table, spec[1] as string))})`;
}

export function buildAggregate(table: Table, options: AggregateOptions): Built {
  const compute = options?.compute;
  if (compute === null || typeof compute !== 'object' || Array.isArray(compute) || Object.keys(compute).length === 0) {
    throw new ValidationError(`aggregate on "${table.name}" needs "compute" with at least one calculation.`, { table: table.name });
  }
  const groupBy = options.groupBy === undefined ? [] : checkFieldList(table, 'groupBy', options.groupBy);

  // Result names must be unique and must not reuse a group field's name.
  const taken = new Set<string>(groupBy);
  const calculations = Object.entries(compute).map(([name, spec]) => {
    const alias = quoteName(name);
    if (taken.has(name)) {
      throw new ValidationError(`aggregate on "${table.name}": the result name "${name}" is used twice (or clashes with a groupBy field).`, {
        table: table.name,
      });
    }
    taken.add(name);
    return `${calculation(table, name, spec)} AS ${alias}`;
  });

  const where = buildWhere(table, options.where);
  const params = [...where.params];
  const columns = [...(groupBy.length ? [selectList(table, groupBy)] : []), ...calculations];
  let sql = `SELECT ${columns.join(', ')} FROM ${quoteName(table.name)}`;
  if (where.sql) sql += ` WHERE ${where.sql}`;
  if (groupBy.length) sql += ` GROUP BY ${groupBy.map((name) => quoteName(columnOf(table, name))).join(', ')}`;

  // You can sort by a group field or by one of the calculations.
  const orderBy = buildOrderBy(table, options.sort, (name) => {
    if (groupBy.includes(name)) return quoteName(columnOf(table, name));
    if (Object.hasOwn(compute, name)) return quoteName(name);
    throw new ValidationError(
      `aggregate on "${table.name}" cannot sort by "${name}". Sort by a groupBy field or a result name.`,
      { table: table.name },
    );
  });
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
