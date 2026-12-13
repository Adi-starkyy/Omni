import type { Field, OnDelete, Table } from '../schema/table.js';
import { AUTO_EXPRESSIONS, SQL_TYPES, defaultLiteral, isIdentity, resolveReference } from '../sql/ddl.js';
import { columnOf } from '../sql/names.js';
import { jsonLiteral } from './defaults.js';
import type { ColumnModel, ForeignKeyModel, ReferentialAction, SchemaModel, TableModel } from './model.js';

// PostgreSQL's own default when no ON DELETE is written is NO ACTION, which is
// not the same as RESTRICT, so it is kept as a separate value.
const DELETE_ACTIONS: Record<OnDelete, ReferentialAction> = {
  cascade: 'cascade',
  setNull: 'set null',
  restrict: 'restrict',
};

/** Describes what the database should look like, according to the table definitions. */
export function modelFromTables(tables: Table[]): SchemaModel {
  return { tables: tables.map((table) => tableModel(table, tables)) };
}

function tableModel(table: Table, allTables: Table[]): TableModel {
  const fields = Object.entries(table.fields);
  const columnsWhere = (flag: (field: Field) => boolean) =>
    fields.filter(([, field]) => flag(field)).map(([name]) => columnOf(table, name));

  return {
    name: table.name,
    columns: fields.map(([name, field]) => columnModel(table, name, field)),
    primaryKey: columnsWhere((field) => field.primary === true),
    unique: columnsWhere((field) => field.unique === true).map((column) => [column]),
    foreignKeys: fields.flatMap(([name, field]) => (field.refersTo ? [foreignKey(table, name, field, allTables)] : [])),
  };
}

function columnModel(table: Table, name: string, field: Field): ColumnModel {
  return {
    name: columnOf(table, name),
    type: SQL_TYPES[field.type].toLowerCase(),
    nullable: !field.required && !field.primary,
    default: defaultExpression(table.name, name, field),
    identity: isIdentity(field),
  };
}

function defaultExpression(tableName: string, fieldName: string, field: Field): string | null {
  if (field.auto) return AUTO_EXPRESSIONS[field.type] ?? null;
  if (field.default === undefined) return null;
  if (typeof field.default === 'boolean') return String(field.default);
  if (field.type === 'json') return jsonLiteral(field.default);
  return defaultLiteral(tableName, fieldName, field);
}

function foreignKey(table: Table, name: string, field: Field, allTables: Table[]): ForeignKeyModel {
  const target = resolveReference(field.refersTo!, allTables);
  return {
    columns: [columnOf(table, name)],
    refTable: target.table,
    refColumns: [target.column],
    onDelete: field.onDelete ? DELETE_ACTIONS[field.onDelete] : 'no action',
  };
}
