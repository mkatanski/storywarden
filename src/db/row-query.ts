import { z } from 'zod';
import type { GameDb } from './database.js';

/**
 * A prepared query whose rows are checked against a zod schema as they are read, so callers get
 * typed rows without asserting a shape. `get` returns `undefined` when no row matches.
 */
export type RowQuery<Row> = {
  get(...params: unknown[]): Row | undefined;
  all(...params: unknown[]): Row[];
};

export type RowQueryInput<Row> = {
  /** Names the rows in errors, for example `compendium record`. */
  label: string;
  row: z.ZodType<Row>;
  sql: string;
};

function parseQueryResult<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);

  if (!result.success) {
    throw new Error(
      `Unexpected ${label} row read from the database: ${z.prettifyError(result.error)}`,
      {
        cause: result.error
      }
    );
  }

  return result.data;
}

/** Prepares `input.sql` once and parses every row it returns with `input.row`. */
export function prepareRowQuery<Row>(db: GameDb, input: RowQueryInput<Row>): RowQuery<Row> {
  const statement = db.prepare(input.sql);
  const rowsSchema = z.array(input.row);

  return {
    get(...params) {
      const row = statement.get(...params);

      return row === undefined ? undefined : parseQueryResult(input.row, row, input.label);
    },
    all(...params) {
      return parseQueryResult(rowsSchema, statement.all(...params), input.label);
    }
  };
}
