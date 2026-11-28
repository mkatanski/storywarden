import { DrizzleQueryError } from 'drizzle-orm';
import { z } from 'zod';
import type { RunResult } from './database';
import { parseQueryResult } from './row-parsing';

/** The rows a query returns: their name in errors, for example `event log`, and their schema. */
export type RowShape<Row> = {
  label: string;
  row: z.ZodType<Row>;
};

/**
 * Runs a Drizzle query. Drizzle wraps whatever the driver throws in a `DrizzleQueryError` whose
 * message is the failed SQL; this rethrows the driver's error itself, so a failed statement reports
 * SQLite's own message, such as `FOREIGN KEY constraint failed` or `database is locked`.
 */
function runQuery<T>(query: () => T): T {
  try {
    return query();
  } catch (error) {
    if (error instanceof DrizzleQueryError && error.cause instanceof Error) {
      throw error.cause;
    }

    throw error;
  }
}

/** Runs a Drizzle select and checks every row it returns against `shape.row`. */
export function selectRows<Row>(query: { all(): unknown[] }, shape: RowShape<Row>): Row[] {
  return parseQueryResult(
    z.array(shape.row),
    runQuery(() => query.all()),
    shape.label
  );
}

/** Runs a Drizzle select for one row and checks it; `undefined` when no row matches. */
export function selectRow<Row>(query: { get(): unknown }, shape: RowShape<Row>): Row | undefined {
  const row = runQuery(() => query.get());

  return row === undefined ? undefined : parseQueryResult(shape.row, row, shape.label);
}

/** Runs a Drizzle select and reports whether it matches a row; it reads no columns. */
export function selectExists(query: { get(): unknown }): boolean {
  return runQuery(() => query.get()) !== undefined;
}

/** Runs a Drizzle insert, update or delete. */
export function runStatement(statement: { run(): RunResult }): RunResult {
  return runQuery(() => statement.run());
}
