import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from './drizzle-campaign.repository';
import { drizzleDatabaseOn, migrationNames } from '@storywarden/core/testing';

const tempDirs: string[] = [];

async function createTempDatabasePath() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-migrations-'));
  tempDirs.push(dir);
  return path.join(dir, 'storywarden.sqlite');
}

/** The migrations a history table records, in the order they were recorded. */
function listAppliedMigrations(
  db: ReturnType<typeof createDatabase>,
  table = '__drizzle_migrations'
) {
  return (
    db.prepare(`SELECT name FROM ${table} ORDER BY rowid`).all() as Array<{ name: string }>
  ).map((row) => row.name);
}

function listTables(db: ReturnType<typeof createDatabase>) {
  return (
    db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as Array<{
      name: string;
    }>
  ).map((row) => row.name);
}

function listColumns(db: ReturnType<typeof createDatabase>, table: string) {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (column) => column.name
  );
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('migrations and the schema', () => {
  it('creates a new database from every migration', () => {
    const db = createDatabase(':memory:');

    runMigrations(db);

    expect(listAppliedMigrations(db)).toEqual(migrationNames());
    expect(listTables(db)).toEqual(
      expect.arrayContaining(['campaigns', 'sessions', 'turns', 'event_log', 'runtime_characters'])
    );
  });

  it('does nothing when every migration is already applied', () => {
    const db = createDatabase(':memory:');

    runMigrations(db);
    const tablesAfterFirstRun = listTables(db);

    expect(() => {
      runMigrations(db);
    }).not.toThrow();
    expect(listAppliedMigrations(db)).toEqual(migrationNames());
    expect(listTables(db)).toEqual(tablesAfterFirstRun);
  });

  it('refuses a database created before the baseline and names its path', async () => {
    const dataFile = await createTempDatabasePath();
    const oldDb = createDatabase(dataFile);

    oldDb.exec(`
      CREATE TABLE schema_migrations (name TEXT PRIMARY KEY);
      INSERT INTO schema_migrations (name) VALUES ('0001_init.sql'), ('0002_session_scene_state.sql');
      CREATE TABLE campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, play_mode TEXT NOT NULL);
    `);
    oldDb.close();

    const db = createDatabase(dataFile);

    expect(() => {
      runMigrations(db);
    }).toThrow(
      `The database at ${realpathSync(dataFile)} was created by an older development version and cannot be ` +
        'upgraded (unknown migrations: 0001_init.sql and 1 more). Delete it ' +
        'and start again; a new database is created on the next run.'
    );
    expect(listAppliedMigrations(db, 'schema_migrations')).toEqual([
      '0001_init.sql',
      '0002_session_scene_state.sql'
    ]);
    expect(listTables(db)).toEqual(['campaigns', 'schema_migrations']);
  });

  it('refuses an in-memory database with an unknown migration history', () => {
    const db = createDatabase(':memory:');

    db.exec(`
      CREATE TABLE schema_migrations (name TEXT PRIMARY KEY);
      INSERT INTO schema_migrations (name) VALUES ('0020_cadence_combatant_subject_backfill.sql');
    `);

    expect(() => {
      runMigrations(db);
    }).toThrow(
      /^The in-memory database was created by an older development version and cannot be upgraded \(unknown migrations: 0020_cadence_combatant_subject_backfill\.sql\)\./
    );
  });

  it('requires every campaign to name its system module and version', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    expect(() =>
      db
        .prepare(`INSERT INTO campaigns (id, name, play_mode) VALUES (?, ?, ?)`)
        .run('camp-1', 'Ashfall', 'solo')
    ).toThrow(/NOT NULL constraint failed: campaigns\.system_module_id/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO campaigns (id, name, play_mode, system_module_id) VALUES (?, ?, ?, ?)`
        )
        .run('camp-1', 'Ashfall', 'solo', 'example-fantasy')
    ).toThrow(/NOT NULL constraint failed: campaigns\.system_module_version/);
  });

  it('identifies encounter combatants by subject only', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    expect(listColumns(db, 'encounter_combatant_states')).toEqual(
      expect.arrayContaining(['subject_kind', 'subject_id'])
    );
    expect(listColumns(db, 'encounter_combatant_states')).not.toContain('character_id');
  });

  it('creates narrative-state tables with the approved enum constraints', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const tables = db
      .prepare(
        `SELECT name
         FROM sqlite_master
         WHERE type = 'table'
           AND name IN (
             'campaign_narrative_refs',
             'relationship_states',
             'narrative_consequences',
             'narrative_threads'
           )
         ORDER BY name`
      )
      .all() as Array<{ name: string }>;

    const relationshipSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'relationship_states'`
      )
      .get() as { sql: string };
    const consequenceSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'narrative_consequences'`
      )
      .get() as { sql: string };
    const threadSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'narrative_threads'`
      )
      .get() as { sql: string };
    const explanationColumns = db.prepare(`PRAGMA table_info(turn_explanations)`).all() as Array<{
      name: string;
      notnull: number;
      dflt_value: string | null;
    }>;

    expect(tables.map((row) => row.name)).toEqual([
      'campaign_narrative_refs',
      'narrative_consequences',
      'narrative_threads',
      'relationship_states'
    ]);

    // drizzle-kit wrote this table when it rebuilt it, without a space after CHECK.
    expect(relationshipSchema.sql).toContain(
      "CHECK(promotion IN ('none', 'gm_context', 'mechanical_candidate'))"
    );
    expect(relationshipSchema.sql).toContain(
      "CHECK(status IN ('active', 'retired', 'superseded'))"
    );
    expect(relationshipSchema.sql).not.toContain('source_ref_kind IN');
    expect(relationshipSchema.sql).not.toContain('target_ref_kind IN');
    expect(consequenceSchema.sql).toContain("CHECK (scope IN ('scene', 'session', 'campaign'))");
    expect(consequenceSchema.sql).toContain(
      "CHECK (status IN ('active', 'resolved', 'superseded', 'retired'))"
    );
    expect(consequenceSchema.sql).not.toContain('subject_ref_kind IN');
    expect(consequenceSchema.sql).not.toContain('target_ref_kind IN');
    expect(threadSchema.sql).toContain(
      "CHECK (status IN ('open', 'advanced', 'resolved', 'closed', 'superseded'))"
    );
    expect(threadSchema.sql).not.toContain('subject_ref_kind IN');
    expect(threadSchema.sql).not.toContain('target_ref_kind IN');
    expect(explanationColumns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'state_ids_json',
          notnull: 1
        })
      ])
    );
  });

  it('rejects unpaired nullable narrative refs on consequences and threads', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });

    expect(() =>
      db
        .prepare(
          `INSERT INTO narrative_consequences (
           id,
           campaign_id,
           kind,
           subject_ref_kind,
           subject_ref_id,
           scope,
           summary,
           detail_json,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'con_invalid',
          campaignId,
          'favor_owed',
          'organization',
          null,
          'campaign',
          'Invalid subject pairing',
          '{}',
          'public',
          'none',
          'active'
        )
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO narrative_threads (
           id,
           campaign_id,
           kind,
           title,
           target_ref_kind,
           target_ref_id,
           summary,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'thr_invalid',
          campaignId,
          'unresolved_debt',
          'Invalid target pairing',
          'faction',
          null,
          'Invalid target pairing',
          'public',
          'none',
          'open'
        )
    ).toThrow();
  });
});
