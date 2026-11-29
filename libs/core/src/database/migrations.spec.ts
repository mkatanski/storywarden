import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { seedCampaign, seedSession } from '../testing/game-db-seeds';
import { shippedMigrationNames } from '../testing/migration-history';
import { createDatabase, type GameDb } from './database';
import { runMigrations } from './migration-runner';

// The data steps of the migrations after the baseline, each run on a database that holds the rows
// it moves: the database is migrated up to the migration, seeded in the schema before it, then
// migrated to the newest schema as an app update would.

const MIGRATIONS = new URL('./migrations/', import.meta.url);

const openConnections: GameDb[] = [];
const tempDirs: string[] = [];

function openDatabase() {
  const db = createDatabase(':memory:');
  openConnections.push(db);
  return db;
}

/** The shipped migration whose name ends with `_<change>`, as drizzle-kit names its folder. */
function migrationNamed(change: string): string {
  const name = shippedMigrationNames().find((migration) => migration.endsWith(`_${change}`));

  if (!name) {
    throw new Error(`No shipped migration is named ${change}`);
  }

  return name;
}

/** A copy of the shipped migrations folder with only the migrations before `migration`. */
function migrationsBefore(migration: string): URL {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storywarden-migrations-'));
  tempDirs.push(dir);

  for (const name of shippedMigrationNames().filter((shipped) => shipped < migration)) {
    fs.cpSync(new URL(`${name}/`, MIGRATIONS), path.join(dir, name), { recursive: true });
  }

  return pathToFileURL(`${dir}/`);
}

/** A database migrated up to, not including, the migration named `change`. */
function openDatabaseBefore(change: string) {
  const db = openDatabase();

  runMigrations(db, migrationsBefore(migrationNamed(change)));
  return db;
}

afterEach(() => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('scope_checkpoints_to_their_campaign', () => {
  /** A checkpoint as the schema before the migration stores it, and its save's log entry. */
  function seedCheckpoint(db: GameDb, id: string, savedIn: string[]) {
    db.prepare('INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)').run(
      id,
      `label of ${id}`,
      JSON.stringify({ recap: id })
    );

    for (const sessionId of savedIn) {
      db.prepare(
        "INSERT INTO event_log (session_id, kind, payload_json) VALUES (?, 'checkpoint_saved', ?)"
      ).run(sessionId, JSON.stringify({ checkpointId: id, label: `label of ${id}` }));
    }
  }

  function readCheckpoints(db: GameDb) {
    return db
      .prepare(
        `SELECT id, campaign_id AS campaignId, session_id AS sessionId, label,
                snapshot_json AS snapshotJson
         FROM checkpoints ORDER BY id`
      )
      .all();
  }

  it("gives each checkpoint the session its save logged, and that session's campaign", () => {
    const db = openDatabaseBefore('scope_checkpoints_to_their_campaign');
    const ashfall = seedCampaign(db, { name: 'Ashfall' });
    const ashfallSession = seedSession(db, { campaignId: ashfall });
    const emberfall = seedCampaign(db, { name: 'Emberfall' });
    const emberfallSession = seedSession(db, { campaignId: emberfall });

    seedCheckpoint(db, 'cp_ashfall', [ashfallSession]);
    seedCheckpoint(db, 'cp_emberfall', [emberfallSession]);
    // Logged twice, which no save does: the oldest entry wins.
    seedCheckpoint(db, 'cp_logged_twice', [emberfallSession, ashfallSession]);

    runMigrations(db);

    expect(readCheckpoints(db)).toEqual([
      {
        id: 'cp_ashfall',
        campaignId: ashfall,
        sessionId: ashfallSession,
        label: 'label of cp_ashfall',
        snapshotJson: '{"recap":"cp_ashfall"}'
      },
      {
        id: 'cp_emberfall',
        campaignId: emberfall,
        sessionId: emberfallSession,
        label: 'label of cp_emberfall',
        snapshotJson: '{"recap":"cp_emberfall"}'
      },
      {
        id: 'cp_logged_twice',
        campaignId: emberfall,
        sessionId: emberfallSession,
        label: 'label of cp_logged_twice',
        snapshotJson: '{"recap":"cp_logged_twice"}'
      }
    ]);
  });

  it('drops a checkpoint that no save logged, or whose session is gone', () => {
    const db = openDatabaseBefore('scope_checkpoints_to_their_campaign');
    const campaignId = seedCampaign(db);
    const sessionId = seedSession(db, { campaignId });

    seedCheckpoint(db, 'cp_kept', [sessionId]);
    seedCheckpoint(db, 'cp_never_logged', []);
    // The event log names sessions without a foreign key.
    seedCheckpoint(db, 'cp_of_a_gone_session', ['session-gone']);
    // A log entry whose payload is not JSON names no checkpoint, and fails nothing.
    db.prepare(
      "INSERT INTO event_log (session_id, kind, payload_json) VALUES (?, 'checkpoint_saved', ?)"
    ).run(sessionId, 'not json');

    runMigrations(db);

    expect(db.prepare('SELECT id FROM checkpoints').pluck().all()).toEqual(['cp_kept']);
  });

  it('refuses a checkpoint without its campaign and session from then on', () => {
    const db = openDatabase();
    runMigrations(db);

    expect(() =>
      db
        .prepare('INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)')
        .run('cp_1', 'camp', '{}')
    ).toThrow(/NOT NULL constraint failed: checkpoints\.campaign_id/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO checkpoints (id, campaign_id, session_id, label, snapshot_json)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run('cp_1', 'missing-campaign', 'missing-session', 'camp', '{}')
    ).toThrow(/FOREIGN KEY constraint failed/);
  });
});
