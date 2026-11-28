import { z } from 'zod';
import { toErrorMessage } from '@storywarden/shared/util';
import type { GameDb } from './database';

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

/** A prepared query that only reports whether it matches a row; it reads no columns. */
export type ExistsQuery = {
  exists(...params: unknown[]): boolean;
};

/** Names a JSON column and the row it was read from, for errors. */
export type JsonColumn = {
  /** The column name, for example `payload_json`. */
  column: string;
  /** The row the column belongs to, for example `event 12`. */
  owner: string;
};

/** Checks a value read from the database against `schema`; `label` names its rows in errors. */
export function parseQueryResult<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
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

/** Prepares `sql` once for existence checks such as `SELECT 1 FROM ... WHERE ...`. */
export function prepareExistsQuery(db: GameDb, sql: string): ExistsQuery {
  const statement = db.prepare(sql);

  return {
    exists(...params) {
      return statement.get(...params) !== undefined;
    }
  };
}

/** Parses a JSON column read from the database and checks the value against `schema`. */
export function parseJsonColumn<T>(schema: z.ZodType<T>, json: string, source: JsonColumn): T {
  let value: unknown;

  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new Error(
      `Invalid ${source.column} stored for ${source.owner}: ${toErrorMessage(error)}`,
      { cause: error }
    );
  }

  const result = schema.safeParse(value);

  if (!result.success) {
    throw new Error(
      `Invalid ${source.column} stored for ${source.owner}: ${z.prettifyError(result.error)}`,
      { cause: result.error }
    );
  }

  return result.data;
}
