import fs from 'node:fs';

const MIGRATIONS = new URL('../database/migrations/', import.meta.url);

/**
 * The name of every migration the app ships, oldest first: the history a database records once
 * the runner has brought it to the newest schema.
 */
export function shippedMigrationNames(): string[] {
  return fs
    .readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
