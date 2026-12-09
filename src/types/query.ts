// Types for where and sort.

import type { Operator } from '../sql/types.js';

export type { Operator };

/** `{ a: 1 }` or `[['a', '>', 1]]`. Field names are checked; values are not (kept simple). */
export type Condition<F extends string> = { [K in F]?: unknown } | [F, Operator, unknown][];
export type Where<F extends string> = Condition<F> | { or: Condition<F>[] };
export type Sort<F extends string> = [F, 'asc' | 'desc'] | [F, 'asc' | 'desc'][];
