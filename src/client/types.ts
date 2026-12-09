import type { RawResult } from '../types/index.js';

/**
 * A "runner" is the only thing that touches the database. To support another
 * database later, write another runner; the SQL builders do not change.
 */
export interface Runner {
  run(sql: string, params: unknown[]): Promise<RawResult>;
  /** Run `fn` in a transaction (a real one on the pool, a SAVEPOINT inside another transaction). */
  transaction<R>(fn: (runner: Runner) => Promise<R>): Promise<R>;
}

// Rows are plain objects. Inside the client they are loosely typed; the strict
// types from ../types are applied once, at the end of connect().
export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
