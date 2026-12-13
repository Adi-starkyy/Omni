// Column defaults have to look identical whether they were written in code or
// read back from PostgreSQL. PostgreSQL rewrites them a little (it adds type
// casts to literals and reformats jsonb), so both sides are normalized here.

/** `'member'::text` or `'x'::character varying(20)`: a quoted literal followed by casts. */
const CAST_LITERAL = /^('(?:[^']|'')*')(?:::[a-z_][a-z0-9_ ]*(?:\([\d, ]+\))?(?:\[\])?)+$/i;
const QUOTED_NUMBER = /^'-?\d+(?:\.\d+)?'$/;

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
