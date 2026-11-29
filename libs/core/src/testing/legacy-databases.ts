import fs from 'node:fs';
import { runInTransaction, type GameDb } from '../database/database';

/** The baseline, which the runner before Drizzle applied as `0001_baseline.sql`. */
const BASELINE_SQL = new URL(
  '../database/migrations/20261128124509_baseline/migration.sql',
  import.meta.url
);

/**
 * Migrates an empty database the way the runner before Drizzle did, so it looks like a player's
 * database from before the takeover: the baseline in one transaction, recorded in
 * `schema_migrations`. The baseline file is that runner's `0001_baseline.sql` verbatim; its
 * statement breakpoints are SQL comments.
 */
export function migrateTheLegacyWay(db: GameDb): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  runInTransaction(db, () => {
    db.exec(fs.readFileSync(BASELINE_SQL, 'utf8'));
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('0001_baseline.sql');
  });
}
