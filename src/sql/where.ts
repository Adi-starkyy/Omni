// WHERE clauses: both short and long forms, plus a single top-level OR.

import { ValidationError } from '../errors/index.js';
import type { Table } from '../schema/table.js';
import { columnOf, getField, quoteName, toParam } from './names.js';
import { OPERATORS, type Built, type Operator, type Triple, type WhereInput } from './types.js';


/** True for: undefined, {}, [] and { or: [] }. Used by the change/remove safety check. */
export function isEmptyWhere(where: WhereInput | undefined | null): boolean {
  if (where === undefined || where === null) return true;
  if (Array.isArray(where)) return where.length === 0;
  if (typeof where !== 'object') return false;
  if ('or' in where) return Array.isArray(where.or) && where.or.length === 0;
  return Object.keys(where).length === 0;
}

/** Turn either "where" form into a list of [field, operator, value] triples. */
function toTriples(table: Table, condition: unknown): Triple[] {
  if (Array.isArray(condition)) {
    return condition.map((item) => {
      if (!Array.isArray(item) || item.length !== 3) {
        throw new ValidationError(
          `In "${table.name}", each where condition must look like [field, operator, value].`,
          { table: table.name },
        );
      }
      return item as Triple;
    });
  }
  if (condition !== null && typeof condition === 'object') {
    if (Object.hasOwn(condition, 'or')) {
      throw new ValidationError(`In "${table.name}", "or" can only be used once, at the top level of where.`, {
        table: table.name,
      });
    }
    return Object.entries(condition).map(([field, value]): Triple => [field, '=', value]); // null is handled later: "=" with null becomes IS NULL
  }
  throw new ValidationError(`In "${table.name}", where must be an object or a list of [field, operator, value].`, {
    table: table.name,
  });
}

/**
 * Build the text after WHERE (empty string when there is no condition).
 * `offset` is how many parameters came before, so numbering continues ($3, $4, ...).
 */
export function buildWhere(table: Table, where: WhereInput | undefined, offset = 0): Built {
  const params: unknown[] = [];
  // Store a value and return its placeholder.
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${offset + params.length}`;
  };

  // One condition (AND-list) -> SQL
  const andGroup = (condition: unknown): string =>
    toTriples(table, condition)
      .map(([name, operator, value]) => buildTest(table, name, operator, value, bind))
      .join(' AND ');

  if (where === undefined || where === null) return { sql: '', params };

  if (!Array.isArray(where) && typeof where === 'object' && 'or' in where) {
    if (Object.keys(where).length > 1) {
      throw new ValidationError(`In "${table.name}", "or" cannot be mixed with other where fields. Put them inside the or-list.`, {
        table: table.name,
      });
    }
    if (!Array.isArray(where.or) || where.or.length === 0) {
      throw new ValidationError(`In "${table.name}", "or" needs a list with at least one condition.`, { table: table.name });
    }
    const groups = where.or.map((condition) => {
      const sql = andGroup(condition);
      if (sql === '') {
        throw new ValidationError(`In "${table.name}", a condition inside "or" cannot be empty.`, { table: table.name });
      }
      return `(${sql})`;
    });
    return { sql: groups.join(' OR '), params };
  }

  return { sql: andGroup(where), params };
}

// What a list field (array: true) understands.
const LIST_OPERATORS: Operator[] = ['=', '!=', 'contains', 'overlaps'];

/** One test such as `"age" >= $1` or `"name" IS NULL`. */
function buildTest(
  table: Table,
  fieldName: string,
  operator: unknown,
  value: unknown,
  bind: (value: unknown) => string,
): string {
  const field = getField(table, fieldName);
  const column = quoteName(columnOf(table, fieldName));
  const where = `where condition on "${table.name}.${fieldName}"`;

  if (value === undefined) {
    throw new ValidationError(`The ${where} has the value undefined. Use null to match empty values.`, {
      table: table.name,
      fields: [fieldName],
    });
  }
  if (typeof operator !== 'string' || !(OPERATORS as readonly string[]).includes(operator)) {
    throw new ValidationError(`The ${where} uses an unknown operator "${String(operator)}". Allowed: ${OPERATORS.join(', ')}.`, {
      table: table.name,
      fields: [fieldName],
    });
  }

  // A list field can only be compared as a whole, or with contains / overlaps.
  const isList = field.array === true;
  if (isList && !LIST_OPERATORS.includes(operator as Operator)) {
    throw new ValidationError(`The ${where} is a list field, so it only supports ${LIST_OPERATORS.map((o) => `"${o}"`).join(', ')}.`, {
      table: table.name,
      fields: [fieldName],
    });
  }
  if (!isList && (operator === 'contains' || operator === 'overlaps')) {
    throw new ValidationError(`The ${where} uses "${operator}", which only works on list fields (array: true).`, { table: table.name, fields: [fieldName] });
  }

  switch (operator as Operator) {
    case 'contains':
    case 'overlaps':
      if (!Array.isArray(value)) {
        throw new ValidationError(`The ${where} needs a list of values for "${operator}".`, { table: table.name, fields: [fieldName] });
      }
      // @> means "has all of these", && means "has at least one of these".
      return `${column} ${operator === 'contains' ? '@>' : '&&'} ${bind(value)}`;
    case '=':
      return value === null ? `${column} IS NULL` : `${column} = ${bind(toParam(field, value))}`;
    case '!=':
      return value === null ? `${column} IS NOT NULL` : `${column} <> ${bind(toParam(field, value))}`;
    case '<':
    case '<=':
    case '>':
    case '>=':
      if (value === null) {
        throw new ValidationError(`The ${where} cannot compare with null using "${operator}". Use "=" or "!=" for null.`, {
          table: table.name,
          fields: [fieldName],
        });
      }
      return `${column} ${operator} ${bind(toParam(field, value))}`;
    case 'like':
    case 'ilike':
      if (typeof value !== 'string') {
        throw new ValidationError(`The ${where} needs a text pattern for "${operator}".`, { table: table.name, fields: [fieldName] });
      }
      return `${column} ${operator.toUpperCase()} ${bind(value)}`;
    case 'between':
      if (!Array.isArray(value) || value.length !== 2 || value.some((end) => end === null || end === undefined)) {
        throw new ValidationError(`The ${where} needs [low, high] for "between", and neither end can be null.`, {
          table: table.name,
          fields: [fieldName],
        });
      }
      return `${column} BETWEEN ${bind(toParam(field, value[0]))} AND ${bind(toParam(field, value[1]))}`;
    case 'in':
    case 'not in':
      if (!Array.isArray(value)) {
        throw new ValidationError(`The ${where} needs a list of values for "${operator}".`, { table: table.name, fields: [fieldName] });
      }
      // The whole list is ONE parameter, so the list can be any length (an empty list is fine too).
      // "x = ANY($1)" means the same as "x IN (...)"; "<> ALL($1)" means "NOT IN (...)".
      return operator === 'in'
        ? `${column} = ANY(${bind(value)})`
        : `${column} <> ALL(${bind(value)})`;
  }
}
