// connect(): registers the tables and builds the `db` object.

import type { Table } from '../schema/table.js';
import { buildCreateEnum, buildCreateTable, buildDropEnum, buildDropTable, enumTypesOf } from '../sql/index.js';
import type { Db } from '../types/index.js';
import { checkRegistry, sortByReferences } from './registry.js';
import { createDatabase, type LogFunction } from './runner.js';
import { makeTableApi } from './table-api.js';
import type { Row, Runner } from './types.js';

export interface ConnectSettings {
  /** Called with every statement and its parameters just before it runs. */
  log?: LogFunction;
}

export function connect<const Tables extends Record<string, Table>>(
  url: string,
  tables: Tables,
  settings: ConnectSettings = {},
): Db<Tables> {
  checkRegistry(tables);
  const tableList = Object.values(tables);
  const database = createDatabase(url, tableList, settings.log);

  // Build the db object (or the `t` object inside a transaction) for one runner.
  function makeDb(runner: Runner, isTransaction: boolean): Row {
    const db: Row = {};
    for (const [key, table] of Object.entries(tables)) db[key] = makeTableApi(table, tableList, runner);

    db.sql = (text: string, params: unknown[] = []) => runner.run(text, params);

    // createTables() and dropTables() are only for tests and demos. Real schema
    // changes will use the future migration engine, which compares these
    // definitions with the live database and previews the SQL first.
    db.createTables = () =>
      runner.transaction(async (r) => {
        // Enum types first: a column cannot use a type that does not exist yet.
        for (const type of enumTypesOf(tableList)) {
          const exists = await r.run('SELECT 1 FROM pg_type WHERE typname = $1', [type.name]);
          if (exists.rows.length === 0) await r.run(buildCreateEnum(type).sql, []);
        }
        for (const table of sortByReferences(tableList)) {
          const { sql, params } = buildCreateTable(table, tableList);
          await r.run(sql, params);
        }
      });
    db.dropTables = () =>
      runner.transaction(async (r) => {
        for (const table of sortByReferences(tableList).reverse()) {
          const { sql, params } = buildDropTable(table);
          await r.run(sql, params);
        }
        for (const type of enumTypesOf(tableList)) await r.run(buildDropEnum(type).sql, []);
      });

    db.transaction = (fn: (t: Row) => Promise<unknown>) => runner.transaction((inner) => fn(makeDb(inner, true)));
    if (!isTransaction) db.close = () => database.close();
    return db;
  }

  // One cast for the whole object. The runtime code is loosely typed; ../types holds the strict API.
  return makeDb(database.runner, false) as unknown as Db<Tables>;
}
