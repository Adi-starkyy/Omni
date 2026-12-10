// All the error classes SafeORM can throw.
// Every error keeps the original error (if there was one) in `cause`.

export interface ErrorDetails {
  cause?: unknown;
  table?: string;
  fields?: string[];
}

/** Base class: catch this to catch everything SafeORM throws. */
export class SafeORMError extends Error {
  readonly table?: string;
  readonly fields?: string[];

  constructor(message: string, details: ErrorDetails = {}) {
    super(message, { cause: details.cause });
    this.name = new.target.name;
    this.table = details.table;
    this.fields = details.fields;
  }
}

/** The input was wrong; thrown before the database is touched. */
export class ValidationError extends SafeORMError {}

/** A dangerous call was refused, e.g. `remove()` with no `where`. */
export class UnsafeOperationError extends SafeORMError {}

/** PostgreSQL error 23505: a unique value already exists. */
export class UniqueError extends SafeORMError {}

/** PostgreSQL error 23503: a foreign key points at a missing record (or is still in use). */
export class ForeignKeyError extends SafeORMError {}

/** PostgreSQL error 23502: NULL was given for a column that cannot be NULL. */
export class NotNullError extends SafeORMError {}

/** PostgreSQL error 23514: a value broke a rule (min, max or oneOf). */
export class CheckError extends SafeORMError {}

/** Any other database problem. */
export class QueryError extends SafeORMError {}
