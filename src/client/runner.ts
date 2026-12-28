// The PostgreSQL runner: a pg.Pool, transactions and savepoints.

import pg from 'pg';
import type { Table } from '../schema/table.js';
import { QueryError } from '../errors/index.js';
import type { RawResult } from '../types/index.js';
import { translateError } from './pg-errors.js';
import type { Runner } from './types.js';

export type LogFunction = (sql: string, params: unknown[]) => void;

export interface Database {
  runner: Runner;
  close(): Promise<void>;
}

export function createDatabase(url: string, tables: Table[], log?: LogFunction): Database {
  // Default pg turns these into JS objects that shift with the local time zone (or into odd interval objects).
  // We keep them as the text PostgreSQL sends: date 'YYYY-MM-DD', datetime 'YYYY-MM-DD HH:MM:SS', interval '1 day'.
  const AS_TEXT = new Set([1082, 1114, 1186]);
  const types = {
    getTypeParser: (oid: number, format?: string) =>
      AS_TEXT.has(oid) ? (text: string) => text : (pg.types.getTypeParser as Function)(oid, format),
  } as unknown as pg.ClientConfig['types'];

  const pool = new pg.Pool({ connectionString: url, types });
  // An idle connection can drop (e.g. the server restarts). Without a handler Node would crash.
  pool.on('error', () => {});

  // Every statement goes through here: log it, run it, translate errors.
  async function exec(target: pg.Pool | pg.PoolClient, sql: string, params: unknown[]): Promise<RawResult> {
    log?.(sql, params);
    try {
      const result = await target.query(sql, params);
      return { rows: result.rows, rowCount: result.rowCount ?? 0 };
    } catch (error) {
      throw translateError(error, tables);
    }
  }

  // After a failed statement PostgreSQL answers COMMIT with ROLLBACK, and does not report an error.
  // Without this check a transaction that saved nothing would look successful.
  async function commit(client: pg.PoolClient): Promise<void> {
    log?.('COMMIT', []);
    let command: string;
    try {
      command = (await client.query('COMMIT')).command;
    } catch (error) {
      throw translateError(error, tables);
    }
    if (command === 'ROLLBACK') {
      throw new QueryError(
        'Nothing was saved: a query failed inside this transaction, so PostgreSQL rolled it all back. ' +
          'To catch an error and carry on, run that step in a nested transaction.',
      );
    }
  }

  // Used outside any transaction: each statement picks a connection from the pool.
  const poolRunner: Runner = {
    run: (sql, params) => exec(pool, sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      let discard = false;
      try {
        await exec(client, 'BEGIN', []);
        const result = await fn(clientRunner(client, { n: 0 }));
        await commit(client);
        return result;
      } catch (error) {
        try {
          await exec(client, 'ROLLBACK', []);
        } catch {
          discard = true; // connection is broken: throw it away instead of reusing it
        }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };

  // Used inside a transaction: one connection, nested transactions are SAVEPOINTs.
  function clientRunner(client: pg.PoolClient, counter: { n: number }): Runner {
    const runner: Runner = {
      run: (sql, params) => exec(client, sql, params),
      async transaction(fn) {
        // The name is generated here, never from user input, so it is safe to put in the SQL.
        const name = `safeorm_sp_${++counter.n}`;
        await exec(client, `SAVEPOINT ${name}`, []);
        try {
          const result = await fn(runner);
          await exec(client, `RELEASE SAVEPOINT ${name}`, []);
          return result;
        } catch (error) {
          try {
            await exec(client, `ROLLBACK TO SAVEPOINT ${name}`, []);
            await exec(client, `RELEASE SAVEPOINT ${name}`, []);
          } catch {
            // If the rollback fails too, the outer transaction is broken anyway. Report the first error.
          }
          throw error;
        }
      },
    };
    return runner;
  }

  return { runner: poolRunner, close: () => pool.end() };
}
