import { isKeyField } from '../schema/keys.js';
import type { Field, OnDelete, Table } from '../schema/table.js';
import { AUTO_EXPRESSIONS, defaultLiteral, isIdentity, modelType, referencedColumns, resolveReference } from '../sql/ddl.js';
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
  const columnsOfFields = (names: readonly string[]) => names.map((name) => columnOf(table, name));

  const primaryKey = table.primaryKey?.length ? columnsOfFields(table.primaryKey) : columnsWhere((field) => field.primary === true);

  return {
    name: table.name,
    ...(table.renamedFrom ? { renamedFrom: table.renamedFrom } : {}),
    columns: fields.map(([name, field]) => columnModel(table, name, field)),
    primaryKey,
    unique: [...columnsWhere((field) => field.unique === true).map((column) => [column]), ...(table.unique ?? []).map(columnsOfFields)],
    foreignKeys: [
      ...fields.flatMap(([name, field]) => (field.refersTo ? [foreignKey(table, name, field, allTables)] : [])),
      ...(table.foreignKeys ?? []).map(
        (key): ForeignKeyModel => ({
          columns: columnsOfFields(key.fields),
          refTable: key.refTable,
          refColumns: referencedColumns(key, allTables),
          onDelete: key.onDelete ? DELETE_ACTIONS[key.onDelete] : 'no action',
        }),
      ),
    ],
  };
}

function columnModel(table: Table, name: string, field: Field): ColumnModel {
  return {
    name: columnOf(table, name),
    type: modelType(table, name),
    nullable: !field.required && !isKeyField(table, name),
    default: defaultExpression(table.name, name, field),
    identity: isIdentity(field),
    ...(field.type === 'enum' ? { enumValues: [...(field.values ?? [])] } : {}),
    ...(field.renamedFrom ? { renamedFrom: field.renamedFrom } : {}),
  };
}

// An expression written in defaultSql is kept as written. PostgreSQL prints expressions in its own
// style (extra brackets, added casts), so a complex one can look different when read back.
function defaultExpression(tableName: string, fieldName: string, field: Field): string | null {
  if (field.auto) return AUTO_EXPRESSIONS[field.type] ?? null;
  if (field.defaultSql !== undefined) return field.defaultSql.trim();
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
