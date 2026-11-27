/**
 * Node types `process.stdout.rows` and `columns` as numbers, but they are undefined when stdout is
 * not a terminal (piped output, tests). Read them through this optional view instead.
 */
export function terminalSize(): { rows?: number; columns?: number } {
  return process.stdout;
}
