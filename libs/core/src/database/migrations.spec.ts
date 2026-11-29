import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { seedCampaign, seedSession } from '../testing/game-db-seeds';
import { migrationNames } from '../testing/migration-names';
import { createDatabase, type GameDb } from './database';
import { runMigrations } from './migration-runner';

// The migrations after the baseline. Each test brings a database up to the migration before its
// subject, writes rows, then runs the subject alone: a later migration changes neither the
// database the subject finds nor the one it leaves.

const MIGRATIONS = new URL('./migrations/', import.meta.url);

const openConnections: GameDb[] = [];
const tempDirs: string[] = [];

function openDatabase() {
  const db = createDatabase(':memory:');
  openConnections.push(db);
  return db;
}

/** A copy of the migrations folder that holds the migrations up to and including `last`. */
function migrationsThrough(last: string): URL {
  const names = migrationNames();
  const end = names.indexOf(last);

  if (end < 0) {
    throw new Error(`There is no migration ${last}`);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storywarden-migrations-'));
  tempDirs.push(dir);

  for (const name of names.slice(0, end + 1)) {
    fs.cpSync(new URL(`${name}/`, MIGRATIONS), path.join(dir, name), { recursive: true });
  }

  return pathToFileURL(`${dir}/`);
}

/** Brings `db` up to the migration before `migration`, the database `migration` finds. */
function migrateUpTo(db: GameDb, migration: string) {
  const names = migrationNames();
  const index = names.indexOf(migration);

  if (index < 1) {
    throw new Error(`${migration} is not a migration after the baseline`);
  }

  runMigrations(db, migrationsThrough(names[index - 1]));
}

/** Runs `migration` on a database `migrateUpTo` prepared, and no migration after it. */
function runMigration(db: GameDb, migration: string) {
  runMigrations(db, migrationsThrough(migration));
}

type RelationshipRow = {
  id: string;
  kind: string;
  targetRefId: string;
  status: 'active' | 'retired' | 'superseded';
};

/** A `trust` or `rivalry` relationship from the NPC `seer` to an NPC, with plain SQL. */
function insertRelationship(db: GameDb, campaignId: string, row: RelationshipRow) {
  db.prepare(
    `INSERT INTO relationship_states (
       id, campaign_id, kind, source_ref_kind, source_ref_id, target_ref_kind, target_ref_id,
       summary, visibility, promotion, status, strength_value
     ) VALUES (?, ?, ?, 'npc', 'seer', 'npc', ?, ?, 'public', 'gm_context', ?, 2)`
  ).run(
    row.id,
    campaignId,
    row.kind,
    row.targetRefId,
    `${row.kind} of the seer and ${row.targetRefId}`,
    row.status
  );
}

function readRelationships(db: GameDb) {
  return db.prepare('SELECT * FROM relationship_states ORDER BY id').all();
}

afterEach(() => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const ONE_ACTIVE_RELATIONSHIP_PER_KEY = '20261129011348_one_active_relationship_per_key';

describe(ONE_ACTIVE_RELATIONSHIP_PER_KEY, () => {
  it('keeps every relationship, and lets a new one take the key of a retired or superseded one', () => {
    const db = openDatabase();

    migrateUpTo(db, ONE_ACTIVE_RELATIONSHIP_PER_KEY);
    const campaignId = seedCampaign(db);
    insertRelationship(db, campaignId, {
      id: 'rel-active',
      kind: 'trust',
      targetRefId: 'oracle',
      status: 'active'
    });
    insertRelationship(db, campaignId, {
      id: 'rel-retired',
      kind: 'trust',
      targetRefId: 'keeper',
      status: 'retired'
    });
    insertRelationship(db, campaignId, {
      id: 'rel-superseded',
      kind: 'rivalry',
      targetRefId: 'oracle',
      status: 'superseded'
    });
    const rows = readRelationships(db);

    runMigration(db, ONE_ACTIVE_RELATIONSHIP_PER_KEY);

    expect(readRelationships(db)).toEqual(rows);

    insertRelationship(db, campaignId, {
      id: 'rel-trust-again',
      kind: 'trust',
      targetRefId: 'keeper',
      status: 'active'
    });
    insertRelationship(db, campaignId, {
      id: 'rel-rivalry-again',
      kind: 'rivalry',
      targetRefId: 'oracle',
      status: 'active'
    });
    expect(() => {
      insertRelationship(db, campaignId, {
        id: 'rel-second-active',
        kind: 'trust',
        targetRefId: 'oracle',
        status: 'active'
      });
    }).toThrow(
      'UNIQUE constraint failed: relationship_states.campaign_id, relationship_states.kind, ' +
        'relationship_states.source_ref_kind, relationship_states.source_ref_id, ' +
        'relationship_states.target_ref_kind, relationship_states.target_ref_id'
    );
    expect(
      db
        .prepare(
          `SELECT id, status FROM relationship_states
           WHERE kind = 'trust' AND target_ref_id = 'keeper' ORDER BY id`
        )
        .all()
    ).toEqual([
      { id: 'rel-retired', status: 'retired' },
      { id: 'rel-trust-again', status: 'active' }
    ]);
  });
});

const SCOPE_CHECKPOINTS = '20261129015857_scope_checkpoints_to_their_campaign';

describe(SCOPE_CHECKPOINTS, () => {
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
    const db = openDatabase();

    migrateUpTo(db, SCOPE_CHECKPOINTS);
    const ashfall = seedCampaign(db, { name: 'Ashfall' });
    const ashfallSession = seedSession(db, { campaignId: ashfall });
    const emberfall = seedCampaign(db, { name: 'Emberfall' });
    const emberfallSession = seedSession(db, { campaignId: emberfall });

    seedCheckpoint(db, 'cp_ashfall', [ashfallSession]);
    seedCheckpoint(db, 'cp_emberfall', [emberfallSession]);
    // Logged twice, which no save does: the oldest entry wins.
    seedCheckpoint(db, 'cp_logged_twice', [emberfallSession, ashfallSession]);

    runMigration(db, SCOPE_CHECKPOINTS);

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
    const db = openDatabase();

    migrateUpTo(db, SCOPE_CHECKPOINTS);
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

    runMigration(db, SCOPE_CHECKPOINTS);

    expect(
      db
        .prepare('SELECT id FROM checkpoints')
        .all()
        .map((row) => row.id)
    ).toEqual(['cp_kept']);
  });

  it('refuses a checkpoint without its campaign and session from then on', () => {
    const db = openDatabase();

    migrateUpTo(db, SCOPE_CHECKPOINTS);
    runMigration(db, SCOPE_CHECKPOINTS);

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

const SCOPE_ENTITIES = '20261129022736_scope_encounter_entities_to_their_session';

describe(SCOPE_ENTITIES, () => {
  /**
   * A wolf as the schema before the migration stores it, with an `hp` resource and an active
   * effect, and the `encounter_entity_instantiated` entries its instantiation logged.
   */
  function seedWolf(db: GameDb, id: string, instantiatedIn: string[]) {
    db.prepare(
      `INSERT INTO instantiated_encounter_entities
         (id, encounter_id, blueprint_ref_kind, blueprint_ref_id, display_name, status)
       VALUES (?, ?, 'creature', 'wolf', 'Wolf', 'active')`
    ).run(id, `enc_of_${id}`);
    db.prepare(
      `INSERT INTO runtime_subject_resource_states
         (subject_kind, subject_id, resource_id, current_value, max_value, visibility)
       VALUES ('encounter_entity', ?, 'hp', 7, 11, 'public')`
    ).run(id);
    db.prepare(
      `INSERT INTO runtime_subject_effect_states
         (id, subject_kind, subject_id, effect_id, status, visibility, duration_json, state_json,
          applied_at)
       VALUES (?, 'encounter_entity', ?, 'pack_tactics', 'active', 'public', '{}', '{}',
               '2026-11-29T10:00:00.000Z')`
    ).run(`fx_${id}`, id);

    for (const sessionId of instantiatedIn) {
      db.prepare(
        `INSERT INTO event_log (session_id, kind, payload_json)
         VALUES (?, 'encounter_entity_instantiated', ?)`
      ).run(sessionId, JSON.stringify({ entityId: id, encounterId: `enc_of_${id}` }));
    }
  }

  function readSubjects(db: GameDb, table: string) {
    return db
      .prepare(`SELECT subject_kind, subject_id FROM ${table} ORDER BY subject_kind, subject_id`)
      .all();
  }

  it('gives each entity the session its instantiation logged, the oldest if several', () => {
    const db = openDatabase();

    migrateUpTo(db, SCOPE_ENTITIES);
    const ashfallSession = seedSession(db, { campaignId: seedCampaign(db, { name: 'Ashfall' }) });
    const emberfallSession = seedSession(db, {
      campaignId: seedCampaign(db, { name: 'Emberfall' })
    });
    seedWolf(db, 'wolf_ashfall', [ashfallSession]);
    // Logged twice, which no instantiation does: the oldest entry wins.
    seedWolf(db, 'wolf_logged_twice', [emberfallSession, ashfallSession]);

    runMigration(db, SCOPE_ENTITIES);

    expect(
      db
        .prepare(
          `SELECT id, session_id AS sessionId, encounter_id AS encounterId, status
           FROM instantiated_encounter_entities ORDER BY id`
        )
        .all()
    ).toEqual([
      {
        id: 'wolf_ashfall',
        sessionId: ashfallSession,
        encounterId: 'enc_of_wolf_ashfall',
        status: 'active'
      },
      {
        id: 'wolf_logged_twice',
        sessionId: emberfallSession,
        encounterId: 'enc_of_wolf_logged_twice',
        status: 'active'
      }
    ]);
  });

  it('drops an entity no instantiation logged, or whose session is gone, with its runtime state', () => {
    const db = openDatabase();

    migrateUpTo(db, SCOPE_ENTITIES);
    const sessionId = seedSession(db, { campaignId: seedCampaign(db) });
    seedWolf(db, 'wolf_kept', [sessionId]);
    seedWolf(db, 'wolf_never_logged', []);
    // The event log names sessions without a foreign key.
    seedWolf(db, 'wolf_of_a_gone_session', ['session-gone']);
    // Its oldest entry decides, even when a later one names a live session; its state goes too.
    seedWolf(db, 'wolf_first_logged_in_a_gone_session', ['session-gone', sessionId]);
    // A character's state under the same id as a dropped entity stays.
    db.prepare(
      `INSERT INTO runtime_subject_resource_states
         (subject_kind, subject_id, resource_id, current_value, max_value, visibility)
       VALUES ('character', 'wolf_never_logged', 'hp', 3, 5, 'public')`
    ).run();
    // A log entry whose payload is not JSON names no entity, and fails nothing.
    db.prepare(
      `INSERT INTO event_log (session_id, kind, payload_json)
       VALUES (?, 'encounter_entity_instantiated', 'not json')`
    ).run(sessionId);

    runMigration(db, SCOPE_ENTITIES);

    expect(
      db
        .prepare('SELECT id FROM instantiated_encounter_entities')
        .all()
        .map((row) => row.id)
    ).toEqual(['wolf_kept']);
    expect(readSubjects(db, 'runtime_subject_resource_states')).toEqual([
      { subject_kind: 'character', subject_id: 'wolf_never_logged' },
      { subject_kind: 'encounter_entity', subject_id: 'wolf_kept' }
    ]);
    expect(readSubjects(db, 'runtime_subject_effect_states')).toEqual([
      { subject_kind: 'encounter_entity', subject_id: 'wolf_kept' }
    ]);
  });

  it('refuses an entity without its session from then on, and needs no started encounter', () => {
    const db = openDatabase();

    migrateUpTo(db, SCOPE_ENTITIES);
    runMigration(db, SCOPE_ENTITIES);
    const sessionId = seedSession(db, { campaignId: seedCampaign(db) });
    const insert = (id: string, entitySessionId: string) =>
      db
        .prepare(
          `INSERT INTO instantiated_encounter_entities
             (id, session_id, encounter_id, blueprint_ref_kind, blueprint_ref_id, display_name,
              status)
           VALUES (?, ?, 'enc_not_started', 'creature', 'wolf', 'Wolf', 'active')`
        )
        .run(id, entitySessionId);

    expect(() => insert('wolf_1', sessionId)).not.toThrow();
    expect(() => insert('wolf_2', 'missing-session')).toThrow(/FOREIGN KEY constraint failed/);
  });
});
