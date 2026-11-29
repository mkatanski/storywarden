import { subscribe } from 'node:diagnostics_channel';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { createDatabase, type GameDb } from '../database/database';
import { runMigrations } from '../database/migration-runner';

/** A migrated in-memory game database that records the statements run on it. */
export type TracedDatabase = {
  connection: GameDb;
  /**
   * Every statement run on the connection since the migrations, in order, with its parameters
   * filled in: the transaction statements (`BEGIN`, `SAVEPOINT`, `RELEASE`, `COMMIT`, `ROLLBACK`)
   * and failed statements included, and the statements SQLite itself runs on an FTS5 table's
   * shadow tables. A spec may empty it to start a new trace.
   */
  statements: string[];
};

/**
 * The channel on which node:sqlite reports each statement once it has run, with its expanded SQL
 * and its connection. Node 24.22 added it; the specs run on Node 26.
 */
const QUERY_CHANNEL = 'sqlite.db.query';

const queryMessage = z.object({ sql: z.string(), database: z.instanceof(DatabaseSync) });

/** The statements of each traced connection, which the one channel subscriber fills. */
const traces = new WeakMap<GameDb, string[]>();
let subscribed = false;

function recordStatement(message: unknown) {
  const query = queryMessage.safeParse(message);

  if (query.success) {
    traces.get(query.data.database)?.push(query.data.sql);
  }
}

/**
 * Opens a migrated in-memory game database whose statements a spec can read back, for specs that
 * pin where transactions begin and end. The connection is one `createDatabase` opens, so it
 * enforces foreign keys. The spec closes it.
 */
export function openTracedDatabase(): TracedDatabase {
  if (!subscribed) {
    subscribe(QUERY_CHANNEL, recordStatement);
    subscribed = true;
  }

  const connection = createDatabase(':memory:');
  const statements: string[] = [];

  traces.set(connection, statements);
  runMigrations(connection);

  if (statements.length === 0) {
    connection.close();
    throw new Error(
      `openTracedDatabase needs a Node.js whose node:sqlite reports statements on '${QUERY_CHANNEL}' ` +
        `(Node.js 24.22 or newer); this is Node.js ${process.version}.`
    );
  }

  statements.length = 0;

  return { connection, statements };
}
