// Loading related records for `with`: one extra query per relation, joined in memory (no N+1).

import { ValidationError } from '../errors/index.js';
import { primaryKeyOf } from '../schema/define.js';
import type { Table } from '../schema/table.js';
import { buildList, type ListOptions } from '../sql/index.js';
import type { Row, Runner } from './types.js';

/** Fail early, before any query runs, if `with` names something that is not a relation. */
export function checkRelations(table: Table, names: readonly string[]): void {
  if (!Array.isArray(names)) {
    throw new ValidationError(`"with" for "${table.name}" must be a list of relation names.`, { table: table.name });
  }
  for (const name of names) {
    const known = (table.hasMany && Object.hasOwn(table.hasMany, name)) || (table.belongsTo && Object.hasOwn(table.belongsTo, name));
    if (!known) {
      const all = [...Object.keys(table.hasMany ?? {}), ...Object.keys(table.belongsTo ?? {})];
      throw new ValidationError(
        `Table "${table.name}" has no relation called "${String(name)}". Its relations are: ${all.join(', ') || '(none)'}.`,
        { table: table.name },
      );
    }
  }
}

/** Fetch the related records with ONE query and attach them to `rows` as `row[name]`. */
export async function attachRelation(owner: Table, name: string, rows: Row[], runner: Runner, allTables: Table[]): Promise<void> {
  if (rows.length === 0) return;
  const byName = (tableName: string) => allTables.find((t) => t.name === tableName)!;

  const fetchAll = async (table: Table, options: ListOptions): Promise<Row[]> => {
    const { sql, params } = buildList(table, options);
    return (await runner.run(sql, params)).rows;
  };

  const many = owner.hasMany && Object.hasOwn(owner.hasMany, name) ? owner.hasMany[name] : undefined;
  if (many) {
    // posts.userId points at users.id: fetch all posts WHERE user_id = ANY(all user ids), group in memory.
    const parentKey = primaryKeyOf(owner)!;
    const ids = unique(rows.map((row) => row[parentKey]));
    const children = await fetchAll(byName(many.table), { where: [[many.key, 'in', ids]] });

    const groups = new Map<unknown, Row[]>();
    for (const child of children) {
      const group = groups.get(child[many.key]);
      if (group) group.push(child);
      else groups.set(child[many.key], [child]);
    }
    for (const row of rows) row[name] = groups.get(row[parentKey]) ?? [];
    return;
  }

  const one = owner.belongsTo![name];
  const other = byName(one.table);
  const otherKey = primaryKeyOf(other)!;
  const ids = unique(rows.map((row) => row[one.key]).filter((id) => id !== null && id !== undefined));
  const parents = ids.length ? await fetchAll(other, { where: [[otherKey, 'in', ids]] }) : [];
  const byId = new Map(parents.map((parent) => [parent[otherKey], parent]));
  for (const row of rows) row[name] = byId.get(row[one.key]) ?? null;
}

function unique<V>(values: V[]): V[] {
  return [...new Set(values)];
}
