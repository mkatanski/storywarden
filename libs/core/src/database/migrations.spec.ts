import { afterEach, describe, expect, it } from 'vitest';
import { seedCampaign } from '../testing/game-db-seeds';
import { migrateTheLegacyWay } from '../testing/legacy-databases';
import { createDatabase, type GameDb } from './database';
import { runMigrations } from './migration-runner';

// The migrations after the baseline, each run on a database the baseline built with rows in it.

const openConnections: GameDb[] = [];

function openDatabase() {
  const db = createDatabase(':memory:');
  openConnections.push(db);
  return db;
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
});

describe('20261129011348_one_active_relationship_per_key', () => {
  it('keeps every relationship, and lets a new one take the key of a retired or superseded one', () => {
    const db = openDatabase();

    migrateTheLegacyWay(db);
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

    runMigrations(db);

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
