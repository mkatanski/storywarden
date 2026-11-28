import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { prepareExistsQuery, prepareRowQuery } from './row-query';

/** What better-sqlite3's `Statement#run` returns. */
export type RunResult = {
  /** Rows inserted, updated or deleted by the statement. */
  changes: number;
  /** The rowid of the last inserted row; a bigint only when safe integers are on. */
  lastInsertRowid: number | bigint;
};

// `get` and `all` return `unknown` on purpose: rows are read through `prepareRowQuery`, which
// checks them against a schema.
type PreparedStatement = {
  run: (...args: unknown[]) => RunResult;
  get: (...args: unknown[]) => unknown;
  all: (...args: unknown[]) => unknown;
};

export type GameDb = {
  readonly open: boolean;
  prepare: (sql: string) => PreparedStatement;
  exec: (sql: string) => unknown;
  transaction: <T extends (...args: never[]) => unknown>(fn: T) => T;
  close: () => unknown;
};

// better-sqlite3 ships no type declarations and this repo does not install `@types/better-sqlite3`,
// so `GameDb` declares the part of its API the app uses and this is the one place it is asserted.
const Database = createRequire(import.meta.url)('better-sqlite3') as new (
  filename: string
) => GameDb;

const databaseListRowSchema = z.object({ name: z.string(), file: z.string() });
const migrationRowSchema = z.object({ name: z.string() });

/**
 * How long a statement waits for another connection's lock before it fails as busy. It equals
 * better-sqlite3's default; the connection sets it anyway, so the wait does not depend on the
 * driver's.
 */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens a connection to the database at `filename` (`:memory:` for an in-memory one), creating
 * its folder. The MCP server process writes to the same file as the app, so the file uses
 * write-ahead logging, which lets one connection read while the other writes, and a write waits up
 * to `BUSY_TIMEOUT_MS` for the other one's lock instead of failing at once. An in-memory database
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
 * becomes a savepoint. Repositories call this instead of `db.transaction(work)`, which only
 * builds the wrapper and does nothing until the wrapper is called; classes that run no SQL
 * themselves inject the `TransactionRunner`, which runs on this.
 */
export function runInTransaction<T>(db: GameDb, work: () => T): T {
  return db.transaction(work)();
}

// The migrations sit next to this file in the source tree, and next to each app bundle, whose
// build copies them into `dist/migrations/`.
function listMigrationFiles() {
  return fs
    .readdirSync(new URL('./migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

/** The absolute path SQLite resolved for the main database; empty for an in-memory database. */
function describeLocation(db: GameDb) {
  const main = prepareRowQuery(db, {
    label: 'attached database',
    row: databaseListRowSchema,
    sql: 'PRAGMA database_list'
  })
    .all()
    .find((entry) => entry.name === 'main');

  return main?.file ? `The database at ${main.file}` : 'The in-memory database';
}

/**
 * Refuses a database whose migration history names migrations that no longer exist. Such a
 * database was created before the schema baseline, and running the baseline on it would leave a
 * schema that matches neither version.
 */
function assertKnownMigrationHistory(db: GameDb, migrationFiles: string[]) {
  const known = new Set(migrationFiles);
  const applied = prepareRowQuery(db, {
    label: 'applied migration',
    row: migrationRowSchema,
    sql: 'SELECT name FROM schema_migrations ORDER BY name'
  }).all();
  const unknown = applied.map((row) => row.name).filter((name) => !known.has(name));

  if (unknown.length > 0) {
    const others = unknown.length > 1 ? ` and ${String(unknown.length - 1)} more` : '';

    throw new Error(
      `${describeLocation(db)} was created by an older development version and cannot be ` +
        `upgraded (unknown migrations: ${unknown[0]}${others}). Delete it and start again; ` +
        'a new database is created on the next run.'
    );
  }
}

export function runMigrations(db: GameDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY
    )
  `);

  const migrationFiles = listMigrationFiles();

  assertKnownMigrationHistory(db, migrationFiles);

  const applyMigration = db.transaction((name: string, sql: string) => {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
  });

  const migrationApplied = prepareExistsQuery(db, 'SELECT 1 FROM schema_migrations WHERE name = ?');

  for (const file of migrationFiles) {
    if (migrationApplied.exists(file)) {
      continue;
    }

    const sql = fs.readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8');
    applyMigration(file, sql);
  }
}
