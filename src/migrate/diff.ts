// Compares what the code wants with what the database has, and lists the
// changes that would make them match. It only compares, it never runs anything.
//
// The list is in a safe order: tables first, then renames, then old rules are
// dropped, then columns change, and new rules (keys, uniques, foreign keys) go on last.
//
// Tables that exist in the database but not in the code are left alone: a
// forgotten table is never dropped by accident.
//
// A rename is never guessed. It happens only when the code says so with
// `renamedFrom`, and only if the old name exists and the new one does not.

import type { ColumnModel, ForeignKeyModel, SchemaModel, TableModel } from './model.js';

export type Change =
  | { kind: 'createTable'; table: TableModel }
  | { kind: 'renameTable'; from: string; to: string }
  | { kind: 'renameColumn'; table: string; from: string; to: string }
  | { kind: 'dropForeignKey'; table: string; foreignKey: ForeignKeyModel }
  | { kind: 'dropUnique'; table: string; columns: string[] }
  | { kind: 'dropPrimaryKey'; table: string; columns: string[] }
  | { kind: 'dropColumn'; table: string; column: ColumnModel }
  | { kind: 'addColumn'; table: string; column: ColumnModel }
  | { kind: 'changeType'; table: string; column: ColumnModel; from: string }
  | { kind: 'setNullable'; table: string; column: string; nullable: boolean }
  | { kind: 'setDefault'; table: string; column: string; default: string | null }
  | { kind: 'setIdentity'; table: string; column: string; identity: boolean }
  | { kind: 'addPrimaryKey'; table: string; columns: string[] }
  | { kind: 'addUnique'; table: string; columns: string[] }
  | { kind: 'addForeignKey'; table: string; foreignKey: ForeignKeyModel }
  /** A difference we do not know how to change yet. The plan must show it, never skip it. */
  | { kind: 'unsupported'; table: string; column?: string; reason: string };

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((name, i) => name === b[i]);
const foreignKeyId = (key: ForeignKeyModel) => `${key.columns}>${key.refTable}(${key.refColumns}) ${key.onDelete}`;
const uniqueId = (columns: readonly string[]) => columns.join(',');

/** What has to change in the database so that it looks like `want`. */
export function diff(want: SchemaModel, have: SchemaModel): Change[] {
  const problems: Change[] = [];
  const { renames, renamed } = findRenames(want, have, problems);

  const haveTables = new Map(renamed.tables.map((t) => [t.name, t]));
  const creates: Change[] = [];
  const dropKeys: Change[] = [];
  const dropColumns: Change[] = [];
  const addColumns: Change[] = [];
  const alters: Change[] = [];
  const addKeys: Change[] = [];

  for (const wanted of want.tables) {
    const existing = haveTables.get(wanted.name);
    if (!existing) {
      // A new table: columns and primary key/unique come with it, foreign keys are added after
      // every table exists, so tables that point at each other work.
      creates.push({ kind: 'createTable', table: { ...wanted, foreignKeys: [] } });
      for (const foreignKey of wanted.foreignKeys) addKeys.push({ kind: 'addForeignKey', table: wanted.name, foreignKey });
      continue;
    }
    compareColumns(wanted, existing, { dropColumns, addColumns, alters });
    compareKeys(wanted, existing, { dropKeys, addKeys });
  }

  return [...problems, ...creates, ...renames, ...dropKeys, ...dropColumns, ...addColumns, ...alters, ...addKeys];
}

/**
 * Finds the renames the code asks for, and returns the database model written with the new names,
 * so everything after this compares like with like (a renamed column with a changed type is a
 * rename plus a type change, not a drop plus an add).
 */
function findRenames(want: SchemaModel, have: SchemaModel, problems: Change[]): { renames: Change[]; renamed: SchemaModel } {
  const haveByName = new Map(have.tables.map((t) => [t.name, t]));
  const wantNames = new Set(want.tables.map((t) => t.name));
  const tableRenames: Change[] = [];
  const columnRenames: Change[] = [];
  const tableMap = new Map<string, string>(); // old table name -> new
  const columnMaps = new Map<string, Map<string, string>>(); // old table name -> (old column -> new)

  for (const wanted of want.tables) {
    let old = haveByName.get(wanted.name);

    // Table rename: only when the old table exists and the new name is free.
    if (!old && wanted.renamedFrom) {
      const candidate = haveByName.get(wanted.renamedFrom);
      if (candidate && wantNames.has(candidate.name)) {
        problems.push({
          kind: 'unsupported',
          table: wanted.name,
          reason: `it says it was renamed from "${candidate.name}", but "${candidate.name}" is still a table in your code.`,
        });
      } else if (candidate && tableMap.has(candidate.name)) {
        problems.push({ kind: 'unsupported', table: wanted.name, reason: `"${candidate.name}" is already the old name of another table.` });
      } else if (candidate) {
        tableRenames.push({ kind: 'renameTable', from: candidate.name, to: wanted.name });
        tableMap.set(candidate.name, wanted.name);
        old = candidate;
      }
      // If the old table does not exist either, this is simply a new table.
    }
    if (!old) continue;

    const haveColumns = new Map(old.columns.map((c) => [c.name, c]));
    const wantColumnNames = new Set(wanted.columns.map((c) => c.name));
    const map = new Map<string, string>();
    for (const column of wanted.columns) {
      if (haveColumns.has(column.name) || !column.renamedFrom) continue;
      const oldColumn = haveColumns.get(column.renamedFrom);
      if (!oldColumn) continue; // nothing to rename: it is a new column
      if (wantColumnNames.has(oldColumn.name)) {
        problems.push({
          kind: 'unsupported',
          table: wanted.name,
          column: column.name,
          reason: `it says it was renamed from "${oldColumn.name}", but "${oldColumn.name}" is still a column in your code.`,
        });
      } else if ([...map.keys()].includes(oldColumn.name)) {
        problems.push({ kind: 'unsupported', table: wanted.name, column: column.name, reason: `"${oldColumn.name}" is already the old name of another column.` });
      } else {
        columnRenames.push({ kind: 'renameColumn', table: wanted.name, from: oldColumn.name, to: column.name });
        map.set(oldColumn.name, column.name);
      }
    }
    if (map.size > 0) columnMaps.set(old.name, map);
  }

  const newColumn = (table: string, column: string) => columnMaps.get(table)?.get(column) ?? column;
  const renamed: SchemaModel = {
    tables: have.tables.map((t) => ({
      ...t,
      name: tableMap.get(t.name) ?? t.name,
      columns: t.columns.map((c) => ({ ...c, name: newColumn(t.name, c.name) })),
      primaryKey: t.primaryKey.map((c) => newColumn(t.name, c)),
      unique: t.unique.map((columns) => columns.map((c) => newColumn(t.name, c))),
      foreignKeys: t.foreignKeys.map((key) => ({
        ...key,
        columns: key.columns.map((c) => newColumn(t.name, c)),
        refTable: tableMap.get(key.refTable) ?? key.refTable,
        refColumns: key.refColumns.map((c) => newColumn(key.refTable, c)),
      })),
    })),
  };
  return { renames: [...tableRenames, ...columnRenames], renamed };
}

function compareColumns(
  wanted: TableModel,
  existing: TableModel,
  out: { dropColumns: Change[]; addColumns: Change[]; alters: Change[] },
): void {
  const table = wanted.name;
  const haveColumns = new Map(existing.columns.map((c) => [c.name, c]));
  const wantColumns = new Map(wanted.columns.map((c) => [c.name, c]));

  for (const column of existing.columns) {
    if (!wantColumns.has(column.name)) out.dropColumns.push({ kind: 'dropColumn', table, column });
  }

  for (const column of wanted.columns) {
    const current = haveColumns.get(column.name);
    if (!current) {
      out.addColumns.push({ kind: 'addColumn', table, column });
      continue;
    }

    if (current.type !== column.type) {
      out.alters.push({ kind: 'changeType', table, column, from: current.type });
    } else if (column.enumValues && current.enumValues && column.enumValues.join('\0') !== current.enumValues.join('\0')) {
      out.alters.push({
        kind: 'unsupported',
        table,
        column: column.name,
        reason: `the values of enum "${column.type}" differ (database: ${current.enumValues.join(', ')}; code: ${column.enumValues.join(', ')}). Changing enum values is not supported yet.`,
      });
    }

    // NOT NULL goes first: PostgreSQL only allows an identity on a column that cannot be null.
    if (current.nullable !== column.nullable) {
      out.alters.push({ kind: 'setNullable', table, column: column.name, nullable: column.nullable });
    }
    if (current.identity !== column.identity) {
      out.alters.push({ kind: 'setIdentity', table, column: column.name, identity: column.identity });
    }
    // An identity column has no default expression, so there is nothing to compare.
    if (!column.identity && !current.identity && current.default !== column.default) {
      out.alters.push({ kind: 'setDefault', table, column: column.name, default: column.default });
    }
  }
}

function compareKeys(wanted: TableModel, existing: TableModel, out: { dropKeys: Change[]; addKeys: Change[] }): void {
  const table = wanted.name;

  if (!same(wanted.primaryKey, existing.primaryKey)) {
    if (existing.primaryKey.length > 0) out.dropKeys.push({ kind: 'dropPrimaryKey', table, columns: existing.primaryKey });
    if (wanted.primaryKey.length > 0) out.addKeys.push({ kind: 'addPrimaryKey', table, columns: wanted.primaryKey });
  }

  const haveUnique = new Set(existing.unique.map(uniqueId));
  const wantUnique = new Set(wanted.unique.map(uniqueId));
  for (const columns of existing.unique) {
    if (!wantUnique.has(uniqueId(columns))) out.dropKeys.push({ kind: 'dropUnique', table, columns });
  }
  for (const columns of wanted.unique) {
    if (!haveUnique.has(uniqueId(columns))) out.addKeys.push({ kind: 'addUnique', table, columns });
  }

  const haveKeys = new Set(existing.foreignKeys.map(foreignKeyId));
  const wantKeys = new Set(wanted.foreignKeys.map(foreignKeyId));
  for (const foreignKey of existing.foreignKeys) {
    if (!wantKeys.has(foreignKeyId(foreignKey))) out.dropKeys.push({ kind: 'dropForeignKey', table, foreignKey });
  }
  for (const foreignKey of wanted.foreignKeys) {
    if (!haveKeys.has(foreignKeyId(foreignKey))) out.addKeys.push({ kind: 'addForeignKey', table, foreignKey });
  }
}
