// Plain shapes used by the SQL builders (loose on purpose; the strict versions are in ../types).

export interface Built {
  sql: string;
  params: unknown[];
}

export const OPERATORS = ['=', '!=', '<', '<=', '>', '>=', 'like', 'ilike', 'in', 'not in'] as const;
export type Operator = (typeof OPERATORS)[number];

export type Triple = [field: string, operator: Operator, value: unknown];
/** One condition: `{ a: 1, b: null }` or `[['a', '>', 1], ['b', 'like', 'x%']]`. */
export type Condition = Record<string, unknown> | Triple[];
/** A condition, or `{ or: [condition, condition] }`. */
export type WhereInput = Condition | { or: Condition[] };

export type Direction = 'asc' | 'desc';
export type SortInput = [string, Direction] | [string, Direction][];

export interface ListOptions {
  where?: WhereInput;
  sort?: SortInput;
  take?: number;
  skip?: number;
}
export interface CountOptions {
  where?: WhereInput;
}
export interface RemoveOptions {
  where?: WhereInput;
  everything?: boolean;
}
export interface ChangeOptions extends RemoveOptions {
  set: Record<string, unknown>;
}

/** PostgreSQL allows at most 65,535 bound parameters in one statement. */
export const MAX_PARAMS = 65535;
