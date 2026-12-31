// The PostgreSQL runner: a pg.Pool, transactions and savepoints.

import { AsyncLocalStorage } from 'node:async_hooks';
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
  // It also reads numeric[] as floating point numbers, which loses digits. The text[] reader keeps them as strings.
  const NUMERIC_LIST = 1231;
  const TEXT_LIST = 1009;
  const defaultParser = pg.types.getTypeParser as Function;
  const types = {
    getTypeParser: (oid: number, format?: string) =>
      AS_TEXT.has(oid) ? (text: string) => text : defaultParser(oid === NUMERIC_LIST ? TEXT_LIST : oid, format),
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

  // The nested transactions the current code is running inside. `parent` is the one waiting for it.
  const inside = new AsyncLocalStorage<{ parent: Runner; open: boolean }[]>();

  // Used outside any transaction: each statement picks a connection from the pool.
  const poolRunner: Runner = {
    run: (sql, params) => exec(pool, sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      let discard = false;
      const scope = transactionScope(client, { n: 0 });
      try {
        await exec(client, 'BEGIN', []);
        const result = await fn(scope.runner);
        await scope.finish();
        await commit(client);
        return result;
      } catch (error) {
        await scope.finish();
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
  //
  // Savepoints are a stack on that one connection, so two of them open side by side would undo
  // each other's work. Everything on one level therefore takes turns: a nested transaction has
  // the connection to itself until it is done.
  function transactionScope(client: pg.PoolClient, counter: { n: number }) {
    let last: Promise<unknown> = Promise.resolve();
    let finished = false;

    function inTurn<T>(task: () => Promise<T>): Promise<T> {
      if (finished) {
        return Promise.reject(new QueryError('This transaction has already finished. Is an "await" missing?'));
      }
      // Waiting here would never end: this level is itself waiting for the code that is asking.
      if (inside.getStore()?.some((frame) => frame.open && frame.parent === runner)) {
        return Promise.reject(
          new QueryError('Inside a nested transaction, use the object it gives you (for example "inner"), not the outer one.'),
        );
      }
      const result = last.then(task);
      last = result.catch(() => {}); // a failure must not block whoever is next
      return result;
    }

    const runner: Runner = {
      run: (sql, params) => inTurn(() => exec(client, sql, params)),
      transaction: (fn) =>
        inTurn(async () => {
          // The name is generated here, never from user input, so it is safe to put in the SQL.
          const name = `safeorm_sp_${++counter.n}`;
          await exec(client, `SAVEPOINT ${name}`, []);
          const child = transactionScope(client, counter);
          const frame = { parent: runner, open: true };
          try {
            const result = await inside.run([...(inside.getStore() ?? []), frame], () => fn(child.runner));
            await child.finish();
            await exec(client, `RELEASE SAVEPOINT ${name}`, []);
            return result;
          } catch (error) {
            await child.finish();
            try {
              await exec(client, `ROLLBACK TO SAVEPOINT ${name}`, []);
              await exec(client, `RELEASE SAVEPOINT ${name}`, []);
            } catch {
              // If the rollback fails too, the outer transaction is broken anyway. Report the first error.
            }
            throw error;
          } finally {
            frame.open = false;
          }
        }),
    };

    // Waits for work that was started but not awaited (Promise.all gives up at the first error),
    // so nothing can run after COMMIT or on a connection that went back to the pool.
    async function finish(): Promise<void> {
      let seen: Promise<unknown>;
      do {
        seen = last;
        await seen;
      } while (seen !== last);
      finished = true;
    }

    return { runner, finish };
  }

  return { runner: poolRunner, close: () => pool.end() };
}
