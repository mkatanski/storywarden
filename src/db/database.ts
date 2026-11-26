import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

type PreparedStatement = {
  run: (...args: unknown[]) => unknown;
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

const Database = createRequire(import.meta.url)('better-sqlite3') as new (
  filename: string
) => GameDb;

export function createDatabase(filename: string): GameDb {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  const db = new Database(filename);

  db.exec('PRAGMA foreign_keys = ON');

  return db;
}

function listMigrationFiles() {
  return fs
    .readdirSync(new URL('./migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

/** The absolute path SQLite resolved for the main database; empty for an in-memory database. */
function describeLocation(db: GameDb) {
  const main = (
    db.prepare('PRAGMA database_list').all() as Array<{ name: string; file: string }>
  ).find((entry) => entry.name === 'main');

  return main?.file ? `The database at ${main.file}` : 'The in-memory database';
}

/**
 * Refuses a database whose migration history names migrations that no longer exist. Such a
 * database was created before the schema baseline, and running the baseline on it would leave a
 * schema that matches neither version.
 */
function assertKnownMigrationHistory(db: GameDb, migrationFiles: string[]) {
  const known = new Set(migrationFiles);
  const applied = db.prepare('SELECT name FROM schema_migrations ORDER BY name').all() as Array<{
    name: string;
  }>;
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

  for (const file of migrationFiles) {
    const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(file) as
      { 1: number } | undefined;

    if (applied) {
      continue;
    }

    const sql = fs.readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8');
    applyMigration(file, sql);
  }
}
