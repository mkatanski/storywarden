export function normalizeSearchTerm(term: string): string {
  return `"${term.replaceAll('"', '""')}"`;
}

/** SQLite's result code for a generic error, `SQLITE_ERROR`. */
const SQLITE_ERROR = 1;

/**
 * True for the error node:sqlite throws when SQLite cannot parse an FTS5 MATCH term. node:sqlite
 * gives every SQLite failure the code `ERR_SQLITE_ERROR` and SQLite's own result code in
 * `errcode`. SQLite reports a bad term with the generic `SQLITE_ERROR`, the same result code as an
 * unknown table or column, so the codes alone cannot tell them apart and the FTS5 message has to.
 * This is the only place that reads SQLite's message text.
 */
export function isInvalidSearchTermError(error: unknown): boolean {
  if (
    !(error instanceof Error) ||
    !('code' in error && error.code === 'ERR_SQLITE_ERROR') ||
    !('errcode' in error && error.errcode === SQLITE_ERROR)
  ) {
    return false;
  }

  return error.message === 'unterminated string' || error.message.startsWith('fts5: syntax error');
}
