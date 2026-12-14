// The methods on one table: db.users.add, db.users.list, ...

import { ValidationError } from '../errors/index.js';
import { primaryKeyFields } from '../schema/keys.js';
import type { Table } from '../schema/table.js';
import {
  buildAdd,
  buildAddBatches,
  buildAggregate,
  buildChange,
  buildCount,
  buildList,
  buildRemove,
  buildTruncate,
  buildUpsert,
  type AggregateOptions,
  type Built,
  type ChangeOptions,
  type CountOptions,
  type ListOptions,
  type RemoveOptions,
  type TruncateOptions,
  type UpsertOptions,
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
    if (relations.length > 0 && listOptions.select !== undefined) {
      throw new ValidationError(`list/first on "${table.name}": "select" cannot be combined with "with", because relations need the full record.`, {
        table: table.name,
      });
    }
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
      const keys = primaryKeyFields(table);
      if (keys.length === 0) {
        throw new ValidationError(`Table "${table.name}" has no primary key, so get() cannot be used. Use first() instead.`, { table: table.name });
      }
      if (id === null || id === undefined) {
        throw new ValidationError(`get() on "${table.name}" needs an id, but got ${String(id)}.`, { table: table.name });
      }
      if (keys.length === 1) return (await find({ where: { [keys[0]]: id }, take: 1 }))[0] ?? null;

      // Composite key: the id is an object with one value per key field.
      const example = `{ ${keys.map((key) => `${key}: ...`).join(', ')} }`;
      if (typeof id !== 'object' || Array.isArray(id)) {
        throw new ValidationError(`"${table.name}" has a primary key of several fields, so get() needs an object like ${example}.`, { table: table.name });
      }
      const given = id as Record<string, unknown>;
      const wrong = Object.keys(given).filter((name) => !keys.includes(name));
      const missing = keys.filter((name) => given[name] === undefined || given[name] === null);
      if (wrong.length > 0 || missing.length > 0) {
        throw new ValidationError(
          `get() on "${table.name}" needs exactly ${example}` +
            (missing.length ? `, but ${missing.join(', ')} is missing or null` : `, but got the extra field ${wrong.join(', ')}`) +
            '.',
          { table: table.name, fields: missing.length ? missing : wrong },
        );
      }
      return (await find({ where: Object.fromEntries(keys.map((key) => [key, given[key]])), take: 1 }))[0] ?? null;
    },

    list: (options: FindOptions = {}) => find(options),

    async first(options: FindOptions = {}) {
      return (await find({ ...options, take: 1 }))[0] ?? null;
    },

    async upsert(record: Row, options: UpsertOptions) {
      const { sql, params } = buildUpsert(table, record, options);
      return (await runner.run(sql, params)).rows[0];
    },

    async aggregate(options: AggregateOptions) {
      const { sql, params } = buildAggregate(table, options); // validates before anything runs
      const { rows } = await runner.run(sql, params);
      // COUNT comes back as text, like in count(). sum and avg stay text on purpose.
      const counts = Object.entries(options.compute)
        .filter(([, spec]) => spec[0] === 'count')
        .map(([name]) => name);
      for (const row of rows) for (const name of counts) row[name] = Number(row[name]);
      return rows;
    },

    async change(options: ChangeOptions) {
      const { sql, params } = buildChange(table, options);
      return (await runner.run(sql, params)).rows;
    },

    async remove(options: RemoveOptions) {
      const { sql, params } = buildRemove(table, options);
      return (await runner.run(sql, params)).rowCount;
    },

    async truncate(options: TruncateOptions) {
      const { sql, params } = buildTruncate(table, options);
      await runner.run(sql, params);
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
        case 'truncate':
          return buildTruncate(table, options);
        case 'count':
          return buildCount(table, options);
        case 'aggregate':
          return buildAggregate(table, options);
        default:
          throw new ValidationError(`explain() does not know "${kind}". Use add, list, first, change, remove, truncate, count or aggregate.`, { table: table.name });
      }
    },
  };
}
