// The methods on one table: db.users.add, db.users.list, ...

import { ValidationError } from '../errors/index.js';
import { primaryKeyOf } from '../schema/define.js';
import type { Table } from '../schema/table.js';
import {
  buildAdd,
  buildAddBatches,
  buildChange,
  buildCount,
  buildList,
  buildRemove,
  type Built,
  type ChangeOptions,
  type CountOptions,
  type ListOptions,
  type RemoveOptions,
} from '../sql/index.js';
import { attachRelation, checkRelations } from './relations.js';
import type { Row, Runner } from './types.js';

interface FindOptions extends ListOptions {
  with?: readonly string[];
}

export function makeTableApi(table: Table, allTables: Table[], runner: Runner) {
  // list + first both use this. Runs the main query, then ONE extra query per requested relation.
  async function find(options: FindOptions): Promise<Row[]> {
    const { with: relations = [], ...listOptions } = options;
    checkRelations(table, relations); // fail before running anything
    const { sql, params } = buildList(table, listOptions);
    const { rows } = await runner.run(sql, params);
    for (const name of relations) await attachRelation(table, name, rows, runner, allTables);
    return rows;
  }

  async function addMany(records: Row[]): Promise<Row[]> {
    const batches = buildAddBatches(table, records); // checks every record before any query
    if (batches.length === 1) return (await runner.run(batches[0].sql, batches[0].params)).rows;
    // More than one INSERT: wrap them so either all of them happen or none.
    return runner.transaction(async (r) => {
      const saved: Row[] = [];
      for (const batch of batches) saved.push(...(await r.run(batch.sql, batch.params)).rows);
      return saved;
    });
  }

  return {
    async add(record: Row) {
      const { sql, params } = buildAdd(table, [record]);
      return (await runner.run(sql, params)).rows[0];
    },

    addMany,

    async get(id: unknown) {
      const key = primaryKeyOf(table);
      if (!key) {
        throw new ValidationError(`Table "${table.name}" has no primary key, so get() cannot be used. Use first() instead.`, { table: table.name });
      }
      if (id === null || id === undefined) {
        throw new ValidationError(`get() on "${table.name}" needs an id, but got ${String(id)}.`, { table: table.name });
      }
      return (await find({ where: { [key]: id }, take: 1 }))[0] ?? null;
    },

    list: (options: FindOptions = {}) => find(options),

    async first(options: FindOptions = {}) {
      return (await find({ ...options, take: 1 }))[0] ?? null;
    },

    async change(options: ChangeOptions) {
      const { sql, params } = buildChange(table, options);
      return (await runner.run(sql, params)).rows;
    },

    async remove(options: RemoveOptions) {
      const { sql, params } = buildRemove(table, options);
      return (await runner.run(sql, params)).rowCount;
    },

    async count(options: CountOptions = {}) {
      const { sql, params } = buildCount(table, options);
      return Number((await runner.run(sql, params)).rows[0].count); // COUNT comes back as text
    },

    explain(kind: string, options: any = {}): Built {
      switch (kind) {
        case 'add':
          return buildAdd(table, [options]);
        case 'list':
          return buildList(table, options);
        case 'first':
          return buildList(table, { ...options, take: 1 });
        case 'change':
          return buildChange(table, options);
        case 'remove':
          return buildRemove(table, options);
        case 'count':
          return buildCount(table, options);
        default:
          throw new ValidationError(`explain() does not know "${kind}". Use add, list, first, change, remove or count.`, { table: table.name });
      }
    },
  };
}
