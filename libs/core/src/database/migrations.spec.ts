import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { seedCampaign } from '../testing/game-db-seeds';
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
  const previous = names[names.indexOf(migration) - 1];

  if (previous === undefined) {
    throw new Error(`There is no migration before ${migration}`);
  }

  runMigrations(db, migrationsThrough(previous));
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
