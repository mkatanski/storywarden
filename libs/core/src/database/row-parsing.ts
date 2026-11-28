import { z } from 'zod';
import { toErrorMessage } from '@storywarden/shared/util';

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
