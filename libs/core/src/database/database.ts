import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { DrizzleDb } from './drizzle-database';

/**
 * A connection to the game database: better-sqlite3's `Database`. An interface rather than a type
 * alias, so that the declarations of other projects can name it: the typings keep `Database` in a
 * namespace they do not export, and an alias of it would be printed as that namespace's member.
 */
export interface GameDb extends Database.Database {
  /** False once the connection is closed. Only the driver changes it. */
  readonly open: boolean;
}

/** What better-sqlite3's `Statement#run` returns. */
export type RunResult = Database.RunResult;

/**
 * How long a statement waits for another connection's lock before it fails as busy. It equals
 * better-sqlite3's default; the connection sets it anyway, so the wait does not depend on the
 * driver's.
 */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens a connection to the database at `filename` (`:memory:` for an in-memory one), creating
 * its folder. Several processes may write to the same file (the TUI and an MCP server process), so
 * the file uses write-ahead logging, which lets one connection read while another writes, and a
 * write waits up to `BUSY_TIMEOUT_MS` for the other one's lock instead of failing at once. An in-memory database
 * keeps its own journal mode. Foreign keys are enforced.
 */
export function createDatabase(filename: string): GameDb {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  const db = new Database(filename);

  // The busy timeout comes first, so switching the journal mode waits for a lock too.
  db.exec(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');

  return db;
}

/**
 * Runs `work` in a transaction on `db` and returns its result. A call inside another transaction
 * becomes a savepoint. `db` is the connection or the Drizzle client on it (`DrizzleDb`): every
 * statement on the one connection runs inside the open transaction, whichever of the two sends it.
 * Repositories call this instead of `db.transaction(work)`, which only builds the wrapper and does
 * nothing until the wrapper is called; classes that run no SQL themselves inject the
 * `TransactionRunner`, which runs on this.
 */
export function runInTransaction<T>(db: GameDb | DrizzleDb, work: () => T): T {
  const connection = '$client' in db ? db.$client : db;

  return connection.transaction(work)();
}
