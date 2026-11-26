export function normalizeSearchTerm(term: string): string {
  return `"${term.replaceAll('"', '""')}"`;
}

/**
 * True for the error better-sqlite3 throws when SQLite cannot parse an FTS5 MATCH term. SQLite
 * reports it with the generic `SQLITE_ERROR` code, the same code as an unknown table or column, so
 * the code alone cannot tell them apart and the FTS5 message has to. This is the only place that
 * reads SQLite's message text.
 */
export function isInvalidSearchTermError(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'SQLITE_ERROR') {
    return false;
  }

  return error.message === 'unterminated string' || error.message.startsWith('fts5: syntax error');
}
