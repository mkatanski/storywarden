import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { seedCampaign, seedSession } from '../testing/game-db-seeds';
import { migrateTheLegacyWay } from '../testing/legacy-databases';
import { migrationNames } from '../testing/migration-names';
import { createDatabase, type GameDb } from './database';
import { runMigrations } from './migration-runner';

const BASELINE = '20261128124509_baseline';
const MIGRATIONS = new URL('./migrations/', import.meta.url);

const openConnections: GameDb[] = [];
const tempDirs: string[] = [];

function openDatabase() {
  const db = createDatabase(':memory:');
  openConnections.push(db);
  return db;
}

/** A migrations folder with the baseline and the given migrations after it, by folder name. */
function migrationsFolder(extra: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storywarden-migrations-'));
  tempDirs.push(dir);
  fs.cpSync(new URL(`${BASELINE}/`, MIGRATIONS), path.join(dir, BASELINE), { recursive: true });

  for (const [name, sql] of Object.entries(extra)) {
    fs.mkdirSync(path.join(dir, name));
    fs.writeFileSync(path.join(dir, name, 'migration.sql'), sql);
  }

  return pathToFileURL(`${dir}/`);
}

function appliedMigrations(db: GameDb) {
  return db
    .prepare('SELECT name FROM __drizzle_migrations ORDER BY id')
    .all()
    .map((row) => row.name);
}

function listTables(db: GameDb) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name);
}

/** How many rows the connection's statements have changed since it opened. */
function totalChanges(db: GameDb) {
  return db.prepare('SELECT total_changes() AS changes').get()?.changes;
}

/** The schema as SQLite stores it: every object and its SQL, without the page numbers. */
function readSchema(db: GameDb) {
  return db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name').all();
}

/**
 * Every row of every table but the migration histories, the FTS5 shadow tables included. Some of
 * those have no rowid, so the rows are sorted by their content.
 */
function dumpRows(db: GameDb) {
  return listTables(db)
    .filter((table) => table !== 'schema_migrations' && table !== '__drizzle_migrations')
    .map((table) => ({
      table,
      rows: db
        .prepare(`SELECT * FROM "${String(table)}"`)
        .all()
        .map((row) => JSON.stringify(row))
        .sort()
    }));
}

function foreignKeysEnabled(db: GameDb) {
  return db.prepare('PRAGMA foreign_keys').get()?.foreign_keys;
}

/** A database with a campaign, a session, a turn, events and a rules section in each FTS index. */
function seedPlayerData(db: GameDb) {
  const campaignId = seedCampaign(db, { name: 'Ashfall' });
  const sessionId = seedSession(db, { campaignId });

  db.exec(`
    INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
    VALUES ('turn-1', '${sessionId}', 1, 1, 'in_progress');
    INSERT INTO event_log (session_id, kind, payload_json, visibility, turn_id, policy_version_id)
    VALUES ('${sessionId}', 'player_input', '{"text":"I listen."}', 'public', 'turn-1', 1),
           ('${sessionId}', 'gm_roll', '{"total":18}', 'gm_hidden', 'turn-1', 1);
    INSERT INTO rules_sections_fts (pack_id, section_id, title, summary, text)
    VALUES ('core', 'initiative', 'Initiative', 'Who acts first', 'Roll initiative.');
  `);

  return { campaignId, sessionId };
}

afterEach(() => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('runMigrations', () => {
  it('creates a new database from every migration and records them in the Drizzle history', () => {
    const db = openDatabase();

    runMigrations(db);

    expect(appliedMigrations(db)).toEqual(migrationNames());
    expect(listTables(db)).toEqual(
      expect.arrayContaining(['campaigns', 'sessions', 'turns', 'event_log', 'rules_sections_fts'])
    );
    expect(listTables(db)).not.toContain('schema_migrations');
    expect(foreignKeysEnabled(db)).toBe(1);
  });

  it('writes nothing to a database that is up to date', () => {
    const db = openDatabase();

    runMigrations(db);
    const history = db.prepare('SELECT * FROM __drizzle_migrations').all();
    const changes = totalChanges(db);

    runMigrations(db);

    expect(db.prepare('SELECT * FROM __drizzle_migrations').all()).toEqual(history);
    expect(totalChanges(db)).toBe(changes);
  });

  it('adopts a database the runner before Drizzle migrated, with its data unchanged', () => {
    const db = openDatabase();

    migrateTheLegacyWay(db);
    seedPlayerData(db);
    const rows = dumpRows(db);

    runMigrations(db);

    // The baseline is recorded as applied, and the migrations after it run.
    expect(appliedMigrations(db)).toEqual(migrationNames());
    expect(listTables(db)).not.toContain('schema_migrations');
    expect(dumpRows(db)).toEqual(rows);
    expect(foreignKeysEnabled(db)).toBe(1);

    // From then on Drizzle owns the history: a second start does nothing.
    const changes = totalChanges(db);
    runMigrations(db);
    expect(totalChanges(db)).toBe(changes);
  });

  it('leaves an adopted database with the same schema as a new one, byte for byte', () => {
    const fresh = openDatabase();
    const adopted = openDatabase();

    runMigrations(fresh);
    migrateTheLegacyWay(adopted);
    runMigrations(adopted);

    expect(readSchema(adopted)).toEqual(readSchema(fresh));
  });

  it('runs every migration on a legacy database whose history is still empty', () => {
    const db = openDatabase();

    db.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY)');

    runMigrations(db);

    expect(appliedMigrations(db)).toEqual(migrationNames());
    expect(listTables(db)).toEqual(expect.arrayContaining(['campaigns', 'turns']));
    expect(listTables(db)).not.toContain('schema_migrations');
  });

  it('refuses a database whose history names a migration this version does not have', () => {
    const db = openDatabase();

    runMigrations(db);
    db.prepare(
      'INSERT INTO __drizzle_migrations (hash, created_at, name, applied_at) VALUES (?, ?, ?, ?)'
    ).run('', 4102444800000, '20991231000000_from_the_future', '2099-12-31T00:00:00.000Z');
    const schema = readSchema(db);

    expect(() => {
      runMigrations(db);
    }).toThrow(
      'The in-memory database was migrated by a newer version of the app and cannot be opened by ' +
        'this one (unknown migrations: 20991231000000_from_the_future). Update the app to open it.'
    );
    expect(readSchema(db)).toEqual(schema);
  });

  it('runs a later migration that rebuilds a parent table without cascading into its children', () => {
    const db = openDatabase();

    runMigrations(db, migrationsFolder());
    const { sessionId } = seedPlayerData(db);
    const rows = dumpRows(db);

    // A table rebuild as drizzle-kit writes one. Inside the migration transaction SQLite ignores
    // its foreign key pragmas; the runner has turned foreign keys off around it.
    runMigrations(
      db,
      migrationsFolder({
        '20270101000000_rebuild_sessions': `PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE \`__new_sessions\` (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  recap TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at TEXT
);
--> statement-breakpoint
INSERT INTO \`__new_sessions\` SELECT * FROM \`sessions\`;
--> statement-breakpoint
DROP TABLE \`sessions\`;
--> statement-breakpoint
ALTER TABLE \`__new_sessions\` RENAME TO \`sessions\`;
--> statement-breakpoint
PRAGMA foreign_keys=ON;
--> statement-breakpoint
CREATE UNIQUE INDEX idx_sessions_one_open_per_campaign ON sessions (campaign_id) WHERE status = 'open';`
      })
    );

    expect(appliedMigrations(db)).toEqual([BASELINE, '20270101000000_rebuild_sessions']);
    expect(dumpRows(db)).toEqual(rows);
    expect(
      db
        .prepare('SELECT session_id FROM turns')
        .all()
        .map((row) => row.session_id)
    ).toEqual([sessionId]);
    expect(foreignKeysEnabled(db)).toBe(1);
  });

  it('rolls back migrations that leave a row without its parent row', () => {
    const db = openDatabase();

    runMigrations(db, migrationsFolder());
    const schema = readSchema(db);

    expect(() => {
      runMigrations(
        db,
        migrationsFolder({
          '20270101000000_orphan_turn': `CREATE TABLE notes (id TEXT PRIMARY KEY);
--> statement-breakpoint
INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
VALUES ('orphan', 'missing-session', 1, 1, 'in_progress');`
        })
      );
    }).toThrow(
      'The migrations 20270101000000_orphan_turn leave rows whose parent row is missing ' +
        '(turns → sessions: 1)'
    );
    expect(appliedMigrations(db)).toEqual([BASELINE]);
    expect(readSchema(db)).toEqual(schema);
    expect(db.prepare('SELECT id FROM turns').all()).toEqual([]);
    expect(foreignKeysEnabled(db)).toBe(1);
  });
});
