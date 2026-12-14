// defineTable(): checks a table definition and returns it unchanged.

import { ValidationError } from '../errors/index.js';
import { ARRAY_TYPES, autoClause, checkSqlExpression, enumTypeName, isFieldType } from '../sql/ddl.js';
import { quoteName, toSnakeCase } from '../sql/names.js';
import { isKeyField, sameFields } from './keys.js';
import type { Field, Table } from './table.js';

export { primaryKeyOf } from './keys.js';

const FIELD_SETTINGS = [
  'type',
  'primary',
  'required',
  'requiredOnCreate',
  'unique',
  'default',
  'defaultSql',
  'auto',
  'refersTo',
  'column',
  'onDelete',
  'min',
  'max',
  'oneOf',
  'length',
  'fixed',
  'precision',
  'scale',
  'array',
  'values',
  'renamedFrom',
];
const NUMBER_TYPES = ['smallint', 'integer', 'bigint', 'decimal', 'real', 'double'];
const TABLE_SETTINGS = ['name', 'fields', 'hasMany', 'belongsTo', 'primaryKey', 'unique', 'foreignKeys', 'renamedFrom'];
const FOREIGN_KEY_SETTINGS = ['fields', 'refTable', 'refFields', 'onDelete'];
const ON_DELETE_VALUES = ['cascade', 'setNull', 'restrict'];

type Fail = (message: string, field?: string) => never;

/**
 * Returns the same object it was given, with its exact type kept.
 * The `const` in `<const T>` has the same effect as writing `as const`
 * yourself, so field types like 'text' are not widened to `string`.
 */
export function defineTable<const T extends Table>(table: T): T {
  checkTable(table);
  return table;
}

// Catches mistakes at definition time with a plain-English message.
function checkTable(table: Table): void {
  const fail: Fail = (message, field) => {
    throw new ValidationError(message, { table: String(table?.name), fields: field ? [field] : undefined });
  };

  if (table === null || typeof table !== 'object') throw new ValidationError('defineTable needs an object.');
  quoteName(table.name);
  for (const setting of Object.keys(table)) {
    if (!TABLE_SETTINGS.includes(setting)) {
      fail(`Table "${table.name}" has an unknown setting "${setting}". Allowed: ${TABLE_SETTINGS.join(', ')}.`);
    }
  }
  if (table.renamedFrom !== undefined) {
    quoteName(table.renamedFrom);
    if (table.renamedFrom === table.name) fail(`Table "${table.name}" has "renamedFrom" set to its own name. Remove it.`);
  }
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
    if (field.renamedFrom !== undefined) {
      quoteName(field.renamedFrom);
      if (field.renamedFrom === snake) fail(`Field "${table.name}.${name}" has "renamedFrom" set to its own column name. Remove it.`, name);
    }
    if (columns.has(snake)) fail(`Two fields of "${table.name}" use the column "${snake}".`, name);
    columns.add(snake);

    if (field.primary) primaryCount++;
    if (field.auto) {
      autoClause(table.name, name, field); // throws if this type cannot be auto
      if (field.default !== undefined) fail(`Field "${table.name}.${name}" cannot have both "auto" and "default".`, name);
      if (field.requiredOnCreate) fail(`Field "${table.name}.${name}" cannot be both "auto" and "requiredOnCreate".`, name);
    }
    if (field.defaultSql !== undefined) {
      checkSqlExpression(table.name, name, field.defaultSql);
      if (field.default !== undefined) fail(`Field "${table.name}.${name}" cannot have both "default" and "defaultSql".`, name);
      if (field.auto) fail(`Field "${table.name}.${name}" cannot have both "auto" and "defaultSql".`, name);
    }
    if (field.refersTo !== undefined && !/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(field.refersTo)) {
      fail(`Field "${table.name}.${name}": refersTo must look like 'table.field', for example 'users.id'.`, name);
    }
    checkRules(table.name, name, field, fail);
    checkType(table, name, field, fail);
  }
  if (primaryCount > 1) {
    fail(`Table "${table.name}" has more than one primary key field. For a key made of several fields, use primaryKey: ['a', 'b'].`);
  }

  checkKeys(table, primaryCount, fail);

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

// A list of two or more real, different field names of this table.
function fieldList(table: Table, label: string, list: unknown, fail: Fail): string[] {
  if (!Array.isArray(list) || list.length < 2) {
    fail(`${label} needs a list of at least two field names. For a single field, use the setting on the field itself.`);
  }
  const names = list as unknown[];
  const seen = new Set<unknown>();
  for (const name of names) {
    if (typeof name !== 'string' || !Object.hasOwn(table.fields, name)) {
      fail(`${label} uses "${String(name)}", but "${table.name}" has no such field.`);
    }
    if (seen.has(name)) fail(`${label} lists "${String(name)}" more than once.`, String(name));
    seen.add(name);
  }
  return names as string[];
}

// primaryKey, unique and foreignKeys: the rules that use several fields together.
function checkKeys(table: Table, primaryFieldCount: number, fail: Fail): void {
  if (table.primaryKey !== undefined) {
    fieldList(table, `The primaryKey of "${table.name}"`, table.primaryKey, fail);
    if (primaryFieldCount > 0) fail(`Table "${table.name}" has both "primaryKey" and a field marked "primary". Use only one of them.`);
  }

  if (table.unique !== undefined) {
    if (!Array.isArray(table.unique)) fail(`The "unique" setting of "${table.name}" must be a list of field lists, like [['a', 'b']].`);
    const seen: string[][] = [];
    table.unique.forEach((combo, i) => {
      const names = fieldList(table, `unique[${i}] of "${table.name}"`, combo, fail);
      if (seen.some((other) => sameFields(other, names))) fail(`"${table.name}" lists the unique rule [${names.join(', ')}] more than once.`);
      seen.push(names);
    });
  }

  if (table.foreignKeys !== undefined) {
    if (!Array.isArray(table.foreignKeys)) fail(`The "foreignKeys" setting of "${table.name}" must be a list.`);
    table.foreignKeys.forEach((key, i) => {
      const label = `foreignKeys[${i}] of "${table.name}"`;
      if (key === null || typeof key !== 'object') fail(`${label} must be an object like { fields, refTable, refFields }.`);
      for (const setting of Object.keys(key)) {
        if (!FOREIGN_KEY_SETTINGS.includes(setting)) fail(`${label} has an unknown setting "${setting}". Allowed: ${FOREIGN_KEY_SETTINGS.join(', ')}.`);
      }

      const names = fieldList(table, `${label}: fields`, key.fields, fail);
      quoteName(key.refTable);
      if (!Array.isArray(key.refFields) || key.refFields.length !== names.length) {
        fail(`${label} needs "refFields" with exactly as many fields as "fields" (${names.length}).`);
      }
      for (const refField of key.refFields) quoteName(refField);
      if (new Set(key.refFields).size !== key.refFields.length) fail(`${label}: "refFields" lists a field more than once.`);

      if (key.onDelete !== undefined) {
        if (!ON_DELETE_VALUES.includes(key.onDelete)) fail(`${label}: onDelete must be 'cascade', 'setNull' or 'restrict'.`);
        const blocking = names.find((name) => table.fields[name].required || isKeyField(table, name));
        if (key.onDelete === 'setNull' && blocking) {
          fail(`${label} cannot use onDelete 'setNull' because "${blocking}" can never be null.`, blocking);
        }
      }
    });
  }
}

// length, fixed, precision, scale, array and values: each belongs to certain types only.
function checkType(table: Table, name: string, field: Field, fail: Fail): void {
  const label = `Field "${table.name}.${name}"`;
  const whole = (setting: string, value: unknown, min: number, max: number) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      fail(`${label}: "${setting}" must be a whole number from ${min} to ${max}.`, name);
    }
  };

  if (field.length !== undefined) {
    if (field.type !== 'text') fail(`${label} is type "${field.type}", and "length" only works for text.`, name);
    whole('length', field.length, 1, 10485760);
  }
  if (field.fixed !== undefined) {
    if (field.length === undefined) fail(`${label} has "fixed" but no "length".`, name);
    if (typeof field.fixed !== 'boolean') fail(`${label}: "fixed" must be true or false.`, name);
  }

  if (field.precision !== undefined || field.scale !== undefined) {
    if (field.type !== 'decimal') fail(`${label} is type "${field.type}", and "precision"/"scale" only work for decimal.`, name);
    if (field.precision === undefined) fail(`${label} has "scale" but no "precision".`, name);
    whole('precision', field.precision, 1, 1000);
    if (field.scale !== undefined) whole('scale', field.scale, 0, field.precision as number);
  }

  if (field.array !== undefined) {
    if (typeof field.array !== 'boolean') fail(`${label}: "array" must be true or false.`, name);
    if (field.array) {
      if (!ARRAY_TYPES.includes(field.type)) {
        fail(`${label} is type "${field.type}", and "array" only works for ${ARRAY_TYPES.join(', ')}.`, name);
      }
      if (field.auto) fail(`${label} cannot be both "array" and "auto".`, name);
      if (field.min !== undefined || field.max !== undefined || field.oneOf !== undefined) {
        fail(`${label} is a list, so "min", "max" and "oneOf" cannot be used.`, name);
      }
      if (field.default !== undefined && !Array.isArray(field.default)) fail(`${label}: the default of a list field must be a list.`, name);
    }
  }

  if (field.type === 'enum') {
    const values = field.values;
    if (!Array.isArray(values) || values.length === 0) fail(`${label} is an enum, so it needs "values" with at least one value.`, name);
    const seen = new Set<unknown>();
    for (const value of values as unknown[]) {
      // PostgreSQL allows at most 63 bytes per enum value.
      if (typeof value !== 'string' || value === '' || value.includes('\0') || Buffer.byteLength(value) > 63) {
        fail(`${label}: every enum value must be a non-empty string of at most 63 bytes.`, name);
      }
      if (seen.has(value)) fail(`${label}: the enum value "${String(value)}" is listed twice.`, name);
      seen.add(value);
    }
    if (field.default !== undefined && !(values as readonly unknown[]).includes(field.default)) {
      fail(`${label}: the default must be one of its values (${(values as string[]).join(', ')}).`, name);
    }
    if (field.oneOf !== undefined) fail(`${label} is an enum, so "oneOf" is not needed. Its "values" already limit it.`, name);
    quoteName(enumTypeName(table, name)); // the type gets a name like "table_column", which must be a safe name
  } else if (field.values !== undefined) {
    fail(`${label} is type "${field.type}", and "values" only works for enum.`, name);
  }
}

// onDelete, min, max and oneOf: make sure they make sense for the field.
function checkRules(tableName: string, name: string, field: Field, fail: Fail): void {
  const label = `Field "${tableName}.${name}"`;

  if (field.onDelete !== undefined) {
    if (!field.refersTo) fail(`${label} has "onDelete" but no "refersTo".`, name);
    if (!ON_DELETE_VALUES.includes(field.onDelete)) {
      fail(`${label}: onDelete must be 'cascade', 'setNull' or 'restrict'.`, name);
    }
    if (field.onDelete === 'setNull' && (field.required || field.primary)) {
      fail(`${label} cannot use onDelete 'setNull' because it can never be null (remove "required").`, name);
    }
  }

  if (field.min !== undefined || field.max !== undefined) {
    if (!NUMBER_TYPES.includes(field.type)) {
      fail(`${label} is type "${field.type}", and "min"/"max" only work for smallint, integer, bigint, decimal, real and double.`, name);
    }
    for (const [key, value] of [['min', field.min], ['max', field.max]] as const) {
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) fail(`${label}: "${key}" must be a number.`, name);
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
      fail(`${label}: "min" (${field.min}) is bigger than "max" (${field.max}).`, name);
    }
  }

  if (field.oneOf !== undefined) {
    if (field.type !== 'text' && field.type !== 'integer') {
      fail(`${label} is type "${field.type}", and "oneOf" only works for text and integer.`, name);
    }
    if (!Array.isArray(field.oneOf) || field.oneOf.length === 0) fail(`${label}: "oneOf" needs a list with at least one value.`, name);
    const expected = field.type === 'text' ? 'string' : 'number';
    for (const value of field.oneOf) {
      if (typeof value !== expected || (typeof value === 'number' && !Number.isFinite(value))) {
        fail(`${label}: every "oneOf" value must be a ${field.type === 'text' ? 'string' : 'number'}.`, name);
      }
    }
  }
}
