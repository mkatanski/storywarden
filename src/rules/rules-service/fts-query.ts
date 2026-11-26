export function normalizeSearchTerm(term: string): string {
  return `"${term.replaceAll('"', '""')}"`;
}

export function isInvalidSearchTermError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === 'unterminated string' || error.message.startsWith('fts5: syntax error'))
  );
}
