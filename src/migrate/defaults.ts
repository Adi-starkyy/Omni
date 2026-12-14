// Column defaults have to look identical whether they were written in code or
// read back from PostgreSQL. PostgreSQL rewrites them a little (it adds type
// casts to literals and reformats jsonb), so both sides are normalized here.

/** `'member'::text` or `'x'::character varying(20)`: a quoted literal followed by casts. */
const CAST_LITERAL = /^('(?:[^']|'')*')(?:::[a-z_][a-z0-9_ ]*(?:\([\d, ]+\))?(?:\[\])?)+$/i;
const QUOTED_NUMBER = /^'-?\d+(?:\.\d+)?'$/;

/** PostgreSQL's long type names, written the short way the model uses: `timestamptz`, `varchar(20)`, `text[]`. */
export function normalizeType(type: string): string {
  return type
    .replace('timestamp with time zone', 'timestamptz')
    .replace('timestamp without time zone', 'timestamp')
    .replace('time without time zone', 'time')
    .replace('character varying', 'varchar')
    .replace(/^character(?=[([]|$)/, 'char');
}

export interface ParsedType {
  /** The type name without its arguments or brackets: 'varchar', 'numeric', 'double precision'. */
  name: string;
  /** The numbers in brackets: [255] for varchar(255), [10, 2] for numeric(10,2), [] for none. */
  args: number[];
  /** True for a list type such as text[]. */
  array: boolean;
}

/** Splits a model type such as `numeric(10,2)` or `varchar(255)[]` into its parts, so two types can be compared. */
export function parseType(type: string): ParsedType {
  const match = /^([a-z_][a-z0-9_ ]*?)(?:\((\d+(?:\s*,\s*\d+)*)\))?(\[\])?$/i.exec(type.trim());
  if (!match) return { name: type.trim(), args: [], array: false };
  return {
    name: match[1],
    args: match[2] ? match[2].split(',').map((n) => Number(n.trim())) : [],
    array: match[3] !== undefined,
  };
}

export interface TypeParts {
  /** The type without its numbers or brackets: 'varchar', 'char', 'numeric', 'text', 'integer'. */
  base: string;
  /** For varchar(n) and char(n). */
  length?: number;
  /** For numeric(p,s). */
  precision?: number;
  /** For numeric(p,s). A numeric(p) has scale 0. */
  scale?: number;
  array: boolean;
}

/** `varchar(255)` becomes { base: 'varchar', length: 255 }, `numeric(10,2)` becomes { base: 'numeric', precision: 10, scale: 2 }. */
export function typeParts(type: string): TypeParts {
  const { name, args, array } = parseType(type);
  if (name === 'varchar' || name === 'char') return { base: name, ...(args[0] !== undefined ? { length: args[0] } : {}), array };
  if (name === 'numeric' && args[0] !== undefined) return { base: name, precision: args[0], scale: args[1] ?? 0, array };
  return { base: name, array };
}

/** Same JSON, same text: keys sorted, no whitespace. jsonb does not keep key order, so neither do we. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((key) => [key, sortKeys(object[key])]),
    );
  }
  return value;
}

export function jsonLiteral(value: unknown): string {
  return `'${canonicalJson(value).replaceAll("'", "''")}'`;
}

function isNumericType(type: string): boolean {
  return type === 'integer' || type === 'bigint' || type === 'smallint' || type === 'real' || type === 'double precision' || type.startsWith('numeric');
}

/**
 * Turns a default expression from pg_get_expr into the form modelFromTables
 * produces: no casts on literals, negative numbers unquoted, jsonb in canonical form.
 * Anything that is not a plain literal (now(), nextval(...)) is returned as it is.
 */
export function normalizeDefault(type: string, expression: string | null): string | null {
  if (expression === null) return null;
  const literal = CAST_LITERAL.exec(expression)?.[1] ?? expression;

  if (type === 'jsonb' && literal.startsWith("'")) {
    try {
      return jsonLiteral(JSON.parse(literal.slice(1, -1).replaceAll("''", "'")));
    } catch {
      return literal;
    }
  }
  // PostgreSQL prints a default of -1 as '-1'::integer.
  if (isNumericType(type) && QUOTED_NUMBER.test(literal)) return literal.slice(1, -1);
  return literal;
}
