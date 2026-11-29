import fs from 'node:fs';

const MIGRATIONS = new URL('../database/migrations/', import.meta.url);

/**
 * The name of every migration this version has, oldest first: the history `runMigrations` records
 * in a database it brought up to date. Specs compare a history with it, so a new migration does
 * not need each of them changed.
 */
export function migrationNames(): string[] {
  return fs
    .readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
