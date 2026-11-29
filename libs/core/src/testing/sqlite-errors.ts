/**
 * SQLite's result codes for the failures specs expect, by their names in SQLite's C API
 * (<https://sqlite.org/rescode.html>): the extended code where SQLite has one.
 */
const SQLITE_RESULT_CODES = {
  SQLITE_ERROR: 1,
  SQLITE_CONSTRAINT_CHECK: 275,
  SQLITE_CONSTRAINT_FOREIGNKEY: 787,
  SQLITE_CONSTRAINT_PRIMARYKEY: 1555
} as const;

/** A SQLite result code that `sqliteError` knows. */
type SqliteResultCode = keyof typeof SQLITE_RESULT_CODES;

/**
 * The fields that identify the error node:sqlite throws for a statement SQLite failed with `code`,
 * for `expect.objectContaining` and `toMatchObject`. node:sqlite gives every SQLite failure the
 * code `ERR_SQLITE_ERROR` and puts SQLite's own result code in `errcode`.
 */
export function sqliteError(code: SqliteResultCode): { code: string; errcode: number } {
  return { code: 'ERR_SQLITE_ERROR', errcode: SQLITE_RESULT_CODES[code] };
}
