import { fileURLToPath } from 'node:url';
import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator';
import { z } from 'zod';
import { runInTransaction, type GameDb } from './database';
import type { RowShape } from './drizzle-queries';
import { parseQueryResult } from './row-parsing';

/**
 * The migrations, in drizzle-kit's folder format (`<timestamp>_<name>/migration.sql`). They sit
 * next to this file in the source tree, and next to each app bundle, whose build copies them into
 * `dist/migrations/`.
 */
const MIGRATIONS_FOLDER = new URL('./migrations/', import.meta.url);

/** The migration history, in the table and columns Drizzle's own migrator uses. */
const MIGRATIONS_TABLE = '__drizzle_migrations';

/**
 * The history the runner before Drizzle kept. It applied one migration, the baseline, which is
 * now the first Drizzle migration, verbatim.
 */
const LEGACY_TABLE = 'schema_migrations';
const LEGACY_BASELINE = '0001_baseline.sql';
const BASELINE = '20261128124509_baseline';

const appliedMigrationRow = { label: 'applied migration', row: z.object({ name: z.string() }) };
const attachedDatabaseRow = {
  label: 'attached database',
  row: z.object({ name: z.string(), file: z.string() })
};
const foreignKeyViolationRow = {
  label: 'foreign key violation',
  row: z.object({ table: z.string(), parent: z.string() })
};
const foreignKeysRow = {
  label: 'foreign keys setting',
  row: z.object({ foreign_keys: z.number() })
};

type MigrationPlan = {
  /** The legacy history exists and is replaced by Drizzle's. */
  legacy: boolean;
  /** Migrations the legacy history already applied: recorded, not run. */
  adopted: MigrationMeta[];
  /** Migrations to run and record. */
  pending: MigrationMeta[];
};

/**
 * Runs raw SQL and checks every row it returns against `shape.row`. The runner works on the
 * connection itself: the migration histories and the pragmas it reads are not in the Drizzle
 * schema.
 */
function readRows<Row>(db: GameDb, sql: string, shape: RowShape<Row>): Row[] {
  return parseQueryResult(z.array(shape.row), db.prepare(sql).all(), shape.label);
}

function tableExists(db: GameDb, table: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

function readNames(db: GameDb, table: string): Set<string> {
  const rows = readRows(
    db,
    `SELECT name FROM "${table}" WHERE name IS NOT NULL ORDER BY name`,
    appliedMigrationRow
  );

  return new Set(rows.map((row) => row.name));
}

function foreignKeysEnabled(db: GameDb): boolean {
  return readRows(db, 'PRAGMA foreign_keys', foreignKeysRow).at(0)?.foreign_keys === 1;
}

/** The absolute path SQLite resolved for the main database; empty for an in-memory database. */
function describeLocation(db: GameDb) {
  const main = readRows(db, 'PRAGMA database_list', attachedDatabaseRow).find(
    (entry) => entry.name === 'main'
  );

  return main?.file ? `The database at ${main.file}` : 'The in-memory database';
}

function listUnknown(names: Iterable<string>, known: ReadonlySet<string>) {
  const unknown = [...names].filter((name) => !known.has(name));
  const others = unknown.length > 1 ? ` and ${String(unknown.length - 1)} more` : '';

  return unknown.length > 0 ? `${unknown[0] ?? ''}${others}` : undefined;
}

/**
 * Refuses a legacy history that names migrations other than the baseline. Such a database was
 * created before the schema baseline, and running the baseline on it would leave a schema that
 * matches neither version.
 */
function assertKnownLegacyHistory(db: GameDb, legacy: ReadonlySet<string>) {
  const unknown = listUnknown(legacy, new Set([LEGACY_BASELINE]));

  if (unknown) {
    throw new Error(
      `${describeLocation(db)} was created by an older development version and cannot be ` +
        `upgraded (unknown migrations: ${unknown}). Delete it and start again; ` +
        'a new database is created on the next run.'
    );
  }
}

/** Refuses a history that names migrations this version does not have: a newer one wrote them. */
function assertKnownHistory(db: GameDb, applied: ReadonlySet<string>, migrations: MigrationMeta[]) {
  const unknown = listUnknown(applied, new Set(migrations.map((migration) => migration.name)));

  if (unknown) {
    throw new Error(
      `${describeLocation(db)} was migrated by a newer version of the app and cannot be opened ` +
        `by this one (unknown migrations: ${unknown}). Update the app to open it.`
    );
  }
}

function planMigrations(db: GameDb, migrations: MigrationMeta[]): MigrationPlan {
  const legacy = tableExists(db, LEGACY_TABLE) ? readNames(db, LEGACY_TABLE) : undefined;

  if (legacy) {
    assertKnownLegacyHistory(db, legacy);
  }

  const applied = tableExists(db, MIGRATIONS_TABLE)
    ? readNames(db, MIGRATIONS_TABLE)
    : new Set<string>();

  assertKnownHistory(db, applied, migrations);

  const adopted = migrations.filter(
    (migration) =>
      migration.name === BASELINE && legacy?.has(LEGACY_BASELINE) && !applied.has(BASELINE)
  );

  return {
    legacy: legacy !== undefined,
    adopted,
    pending: migrations.filter(
      (migration) => !applied.has(migration.name) && !adopted.includes(migration)
    )
  };
}

function recordMigration(db: GameDb, migration: MigrationMeta) {
  db.prepare(
    `INSERT INTO "${MIGRATIONS_TABLE}" (hash, created_at, name, applied_at) VALUES (?, ?, ?, ?)`
  ).run(migration.hash, migration.folderMillis, migration.name, new Date().toISOString());
}

/** Fails the transaction when the migrations it ran left a row whose parent row is missing. */
function assertForeignKeys(db: GameDb, pending: MigrationMeta[]) {
  const violations = readRows(db, 'PRAGMA foreign_key_check', foreignKeyViolationRow);

  if (violations.length > 0) {
    const counts = new Map<string, number>();

    for (const { table, parent } of violations) {
      const link = `${table} → ${parent}`;
      counts.set(link, (counts.get(link) ?? 0) + 1);
    }

    const summary = [...counts].map(([link, count]) => `${link}: ${String(count)}`);

    throw new Error(
      `The migrations ${pending.map((migration) => migration.name).join(', ')} leave rows ` +
        `whose parent row is missing (${summary.join(', ')})`
    );
  }
}

function applyPlan(db: GameDb, { legacy, adopted, pending }: MigrationPlan) {
  if (legacy) {
    db.exec(`DROP TABLE "${LEGACY_TABLE}"`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS "${MIGRATIONS_TABLE}" (
      id INTEGER PRIMARY KEY,
      hash TEXT NOT NULL,
      created_at NUMERIC,
      name TEXT,
      applied_at TEXT
    )
  `);

  for (const migration of adopted) {
    recordMigration(db, migration);
  }

  for (const migration of pending) {
    for (const statement of migration.sql) {
      db.exec(statement);
    }

    recordMigration(db, migration);
  }

  if (pending.length > 0) {
    assertForeignKeys(db, pending);
  }
}

function isEmpty(plan: MigrationPlan) {
  return !plan.legacy && plan.pending.length === 0;
}

/**
 * Brings the database up to the newest migration in `folder`. Migrations run in folder-name order
 * in one immediate transaction, all or none, and each is recorded in `__drizzle_migrations`.
 *
 * A database created by the runner before Drizzle, with the baseline in `schema_migrations`, adopts
 * it: the baseline is recorded as applied without running, and `schema_migrations` is dropped. A
 * history that names a migration this version lacks is refused, as is a legacy history from before
 * the baseline.
 *
 * Not Drizzle's `migrate()`: SQLite ignores `PRAGMA foreign_keys = OFF` inside a transaction, so a
 * migration that rebuilds a table would cascade deletes into its child tables. Foreign keys are
 * turned off around the transaction instead, and `PRAGMA foreign_key_check` runs before the commit.
 */
export function runMigrations(db: GameDb, folder: URL = MIGRATIONS_FOLDER): void {
  const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(folder) });

  // A database that is up to date takes no write lock, so a process that starts while another
  // one writes does not wait. The deferred transaction only reads, so the history comes from one
  // snapshot even if another process migrates in the meantime.
  if (isEmpty(runInTransaction(db, () => planMigrations(db, migrations), 'deferred'))) {
    return;
  }

  const foreignKeys = foreignKeysEnabled(db);

  db.exec('PRAGMA foreign_keys = OFF');

  try {
    runInTransaction(
      db,
      () => {
        // Planned again under the write lock: another process may have migrated in the meantime.
        applyPlan(db, planMigrations(db, migrations));
      },
      'immediate'
    );
  } finally {
    db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`);
  }
}
