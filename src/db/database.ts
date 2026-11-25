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

export function runMigrations(db: GameDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY
    )
  `);

  const migrationsDir = new URL('./migrations/', import.meta.url);
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const applyMigration = db.transaction((name: string, sql: string) => {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
  });

  for (const file of migrationFiles) {
    const applied = db
      .prepare('SELECT 1 FROM schema_migrations WHERE name = ?')
      .get(file) as { 1: number } | undefined;

    if (applied) {
      continue;
    }

    const sql = fs.readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8');
    applyMigration(file, sql);
  }
}
