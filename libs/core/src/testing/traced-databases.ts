import Database from 'better-sqlite3';
import type { GameDb } from '../database/database';
import { runMigrations } from '../database/migration-runner';

/** A migrated in-memory game database that records the statements run on it. */
export type TracedDatabase = {
  connection: GameDb;
  /**
   * Every statement run on the connection since the migrations, in order, with its parameters
   * filled in: the transaction statements better-sqlite3 runs (`BEGIN`, `SAVEPOINT`, `RELEASE`,
   * `COMMIT`, `ROLLBACK`) included. A spec may empty it to start a new trace.
   */
  statements: string[];
};

/**
 * Opens a migrated in-memory game database whose statements a spec can read back, for specs that
 * pin where transactions begin and end. The connection enforces foreign keys, as `createDatabase`'s
 * do. The spec closes it.
 */
export function openTracedDatabase(): TracedDatabase {
  const statements: string[] = [];
  const connection: GameDb = new Database(':memory:', {
    verbose: (statement) => {
      if (typeof statement === 'string') {
        statements.push(statement);
      }
    }
  });

  connection.exec('PRAGMA foreign_keys = ON');
  runMigrations(connection);
  statements.length = 0;

  return { connection, statements };
}
