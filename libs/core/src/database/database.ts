import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementResultingChanges } from 'node:sqlite';
import type { DrizzleDb } from './drizzle-database';
import type { SyncWork } from './transaction-runner';

/**
 * A connection to the game database: a `DatabaseSync` of Node's built-in `node:sqlite`, so the
 * apps carry no native module.
 */
export type GameDb = DatabaseSync;

/** What a statement's `run` returns: how many rows it changed and the last inserted rowid. */
export type RunResult = StatementResultingChanges;

/**
 * How a transaction that is not nested takes the write lock: `deferred` at its first write,
 * `immediate` when it begins.
 */
export type TransactionBehavior = 'deferred' | 'immediate';

/**
 * How long a statement waits for another connection's lock before it fails as busy. node:sqlite
 * waits for none by default, so the connection sets it.
 */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * The savepoint a nested transaction runs in. SQLite resolves a savepoint name to the newest
 * savepoint of that name, so every level shares this one.
 */
const NESTED_SAVEPOINT = 'storywarden_nested';

/**
 * True for a promise or anything else with a `then` method, such as a Drizzle query that was built
 * but not run: awaiting it later would run its statement outside the transaction.
 */
function isThenable(value: unknown): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

/**
 * Opens a connection to the database at `filename` (`:memory:` for an in-memory one), creating
 * its folder. Several processes may write to the same file (the TUI and an MCP server process), so
 * the file uses write-ahead logging, which lets one connection read while another writes, and a
 * write waits up to `BUSY_TIMEOUT_MS` for the other one's lock instead of failing at once. An
 * in-memory database keeps its own journal mode. Foreign keys are enforced, whatever the driver's
 * default.
 */
export function createDatabase(filename: string): GameDb {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  const db = new DatabaseSync(filename);

  // The busy timeout comes first, so switching the journal mode waits for a lock too.
  db.exec(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');

  return db;
}

/**
 * Runs `work` in a transaction on `db` and returns its result: it commits when the work returns
 * and rolls back when the work throws. A call inside another transaction becomes a savepoint, and a
 * failure rolls back only that savepoint. `db` is the connection or the Drizzle client on it
 * (`DrizzleDb`): every statement on the one connection runs inside the open transaction, whichever
 * of the two sends it. Classes that run no SQL themselves inject the `TransactionRunner`, which
 * runs on this.
 *
 * The work must be synchronous: the transaction commits when the work returns, so writes after an
 * `await` would land outside it. Work that returns a promise does not compile, and work forced
 * through a cast that returns one, or any thenable, such as a Drizzle query without `.run()`,
 * `.all()` or `.get()`, is rolled back and fails.
 *
 * `behavior` decides when a transaction that is not nested takes the write lock; a nested one
 * already runs under its parent's. It begins immediate unless the caller asks for deferred. The TUI
 * and the MCP server can write the same file, and a transaction reads before it writes: a deferred
 * one whose read came before the other process committed fails at its first write with "database
 * is locked" at once, because SQLite does not wait the busy timeout for an outdated snapshot, while
 * an immediate one waits up to the busy timeout for the write lock when it begins. Only work that
 * merely reads, and must not wait for a writer, asks for deferred: the migration runner's plan.
 */
export function runInTransaction<T>(
  db: GameDb | DrizzleDb,
  work: SyncWork<T>,
  behavior: TransactionBehavior = 'immediate'
): T {
  const connection = '$client' in db ? db.$client : db;
  const nested = connection.isTransaction;

  connection.exec(nested ? `SAVEPOINT ${NESTED_SAVEPOINT}` : `BEGIN ${behavior.toUpperCase()}`);

  try {
    const result = work();

    if (isThenable(result)) {
      throw new TypeError(
        'Transaction work must be synchronous: it returned a promise, or a query it did not run'
      );
    }

    connection.exec(nested ? `RELEASE ${NESTED_SAVEPOINT}` : 'COMMIT');

    return result;
  } catch (error) {
    // Some failures end the whole transaction in SQLite itself; then there is nothing to undo.
    if (connection.isTransaction) {
      if (nested) {
        connection.exec(`ROLLBACK TO ${NESTED_SAVEPOINT}`);
        connection.exec(`RELEASE ${NESTED_SAVEPOINT}`);
      } else {
        connection.exec('ROLLBACK');
      }
    }

    throw error;
  }
}
