// Plain shapes used by the SQL builders (loose on purpose; the strict versions are in ../types).

export interface Built {
  sql: string;
  params: unknown[];
}

export const OPERATORS = ['=', '!=', '<', '<=', '>', '>=', 'like', 'ilike', 'in', 'not in', 'between', 'contains', 'overlaps'] as const;
export type Operator = (typeof OPERATORS)[number];

export type Triple = [field: string, operator: Operator, value: unknown];
/** One condition: `{ a: 1, b: null }` or `[['a', '>', 1], ['b', 'like', 'x%']]`. */
export type Condition = Record<string, unknown> | Triple[];
/** A condition, or `{ or: [condition, condition] }`. */
export type WhereInput = Condition | { or: Condition[] };

export type Direction = 'asc' | 'desc';
export type SortInput = [string, Direction] | [string, Direction][];

export type Lock = 'update' | 'share';

export interface ListOptions {
  where?: WhereInput;
  sort?: SortInput;
  take?: number;
  skip?: number;
  /** Only these fields are selected (default: all). */
  select?: string[];
  distinct?: boolean;
  lock?: Lock;
}
export interface CountOptions {
  where?: WhereInput;
}
export interface RemoveOptions {
  where?: WhereInput;
  everything?: boolean;
}
export interface TruncateOptions {
  everything?: boolean;
  /** Also restart identity (auto number) counters from 1. */
  restartIdentity?: boolean;
  /** Also empty every table that points at this one with a foreign key. */
  cascade?: boolean;
}
export interface ChangeOptions extends RemoveOptions {
  set: Record<string, unknown>;
}

/** ['count'], ['count', field], ['sum', field], ['avg', field], ['min', field] or ['max', field]. */
export type AggregateSpec = [fn: string, field?: string];

export interface AggregateOptions {
  where?: WhereInput;
  groupBy?: string[];
  /** Result name -> calculation, for example `{ revenue: ['sum', 'total'] }`. */
  compute: Record<string, AggregateSpec>;
  sort?: SortInput;
  take?: number;
  skip?: number;
}

export interface UpsertOptions {
  /** The fields that decide "already exists" (the primary key or a unique field). */
  on: string[];
  /** Fields to overwrite when the record exists. Default: every field that was given, except `on`. */
  update?: string[];
}

/** PostgreSQL allows at most 65,535 bound parameters in one statement. */
export const MAX_PARAMS = 65535;
