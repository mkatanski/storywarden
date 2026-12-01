import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  seedSession,
  sqliteError
} from '@storywarden/core/testing';
import type { CreateEncounterEntityInput } from '../../application/ports/encounter-entity.repository';
import { DrizzleEncounterEntityRepository } from './drizzle-encounter-entity.repository';

const LONG_AGO = '2000-01-01 00:00:00';

const SESSION_ID = 'session_1';

/** The repository on a database with the session `session_1`, whose entities it stores. */
function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  seedSession(db, { campaignId: seedCampaign(db), id: SESSION_ID });

  return { db, entities: new DrizzleEncounterEntityRepository(drizzleDatabaseOn(db)) };
}

function goblin(overrides: Partial<CreateEncounterEntityInput> = {}): CreateEncounterEntityInput {
  return {
    sessionId: SESSION_ID,
    encounterId: 'enc_1',
    blueprintRef: { kind: 'monster', id: 'goblin' },
    displayName: 'Goblin',
    summary: ['Small', 'Sneaky'],
    status: 'active',
    ...overrides
  };
}

describe('DrizzleEncounterEntityRepository', () => {
  it('returns the stored row of a created entity, under a new id when none is given', () => {
    const { entities } = seedRepository();

    const boss = entities.create(goblin({ id: 'ent_1', sideKey: 'foes', moduleState: { hp: 7 } }));
    const minion = entities.create(goblin());

    expect(boss).toEqual({
      id: 'ent_1',
      encounterId: 'enc_1',
      blueprintRef: { kind: 'monster', id: 'goblin' },
      displayName: 'Goblin',
      summary: ['Small', 'Sneaky'],
      sideKey: 'foes',
      moduleState: { hp: 7 },
      status: 'active',
      createdAt: expect.any(String),
      updatedAt: expect.any(String)
    });
    expect(minion).toEqual(expect.objectContaining({ id: expect.any(String), moduleState: {} }));
    expect(minion).not.toHaveProperty('sideKey');
    expect(entities.get(minion.id)).toEqual(minion);
    expect(entities.get('missing')).toBeNull();
  });

  it("lists one encounter's entities oldest first, by id among entities created at the same time", () => {
    const { db, entities } = seedRepository();
    entities.create(goblin({ id: 'ent_b' }));
    entities.create(goblin({ id: 'ent_a', status: 'removed' }));
    entities.create(goblin({ id: 'ent_c' }));
    entities.create(goblin({ id: 'ent_other', encounterId: 'enc_2' }));
    db.prepare('UPDATE instantiated_encounter_entities SET created_at = ?').run(LONG_AGO);
    db.prepare(
      `UPDATE instantiated_encounter_entities SET created_at = '1999-01-01 00:00:00' WHERE id = 'ent_c'`
    ).run();

    expect(entities.listByEncounter('enc_1').map((row) => row.id)).toEqual([
      'ent_c',
      'ent_a',
      'ent_b'
    ]);
  });

  it("lists one session's entities in every encounter, oldest first, removed ones included", () => {
    const { db, entities } = seedRepository();
    const otherSessionId = seedSession(db, { campaignId: seedCampaign(db, { name: 'Emberfall' }) });
    entities.create(goblin({ id: 'ent_b' }));
    entities.create(goblin({ id: 'ent_a', status: 'removed' }));
    entities.create(goblin({ id: 'ent_c', encounterId: 'enc_2' }));
    entities.create(goblin({ id: 'ent_other', sessionId: otherSessionId }));
    db.prepare('UPDATE instantiated_encounter_entities SET created_at = ?').run(LONG_AGO);
    db.prepare(
      `UPDATE instantiated_encounter_entities SET created_at = '1999-01-01 00:00:00' WHERE id = 'ent_c'`
    ).run();

    expect(entities.listBySession(SESSION_ID).map((row) => [row.id, row.status])).toEqual([
      ['ent_c', 'active'],
      ['ent_a', 'removed'],
      ['ent_b', 'active']
    ]);
    expect(entities.listBySession(otherSessionId).map((row) => row.id)).toEqual(['ent_other']);
    expect(entities.listBySession('missing-session')).toEqual([]);
  });

  it('marks an entity removed and returns it, or null for an unknown id', () => {
    const { db, entities } = seedRepository();
    entities.create(goblin({ id: 'ent_1' }));
    db.prepare('UPDATE instantiated_encounter_entities SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    const removed = entities.markRemoved('ent_1');

    expect(removed).toEqual(expect.objectContaining({ id: 'ent_1', status: 'removed' }));
    expect(removed?.createdAt).toBe(LONG_AGO);
    expect(removed?.updatedAt).not.toBe(LONG_AGO);
    expect(entities.markRemoved('missing')).toBeNull();
  });

  it('reads an entity only in the session that instantiated it, and refuses an unknown session', () => {
    const { db, entities } = seedRepository();
    const otherSessionId = seedSession(db, { campaignId: seedCampaign(db, { name: 'Emberfall' }) });
    const boss = entities.create(goblin({ id: 'ent_1' }));

    expect(entities.getInSession(SESSION_ID, 'ent_1')).toEqual(boss);
    expect(entities.getInSession(otherSessionId, 'ent_1')).toBeNull();
    expect(entities.getInSession(SESSION_ID, 'missing')).toBeNull();
    expect(() => entities.create(goblin({ id: 'ent_2', sessionId: 'missing-session' }))).toThrow(
      'FOREIGN KEY constraint failed'
    );
  });

  it('keeps the driver error of a duplicate id', () => {
    const { entities } = seedRepository();
    entities.create(goblin({ id: 'ent_1' }));

    expect(() => entities.create(goblin({ id: 'ent_1' }))).toThrow(
      expect.objectContaining({
        message: 'UNIQUE constraint failed: instantiated_encounter_entities.id',
        ...sqliteError('SQLITE_CONSTRAINT_PRIMARYKEY')
      })
    );
  });

  it('names the column and the entity when a stored summary is not a list of strings', () => {
    const { db, entities } = seedRepository();
    entities.create(goblin({ id: 'ent_1' }));
    db.prepare(`UPDATE instantiated_encounter_entities SET summary_json = '[1]'`).run();

    expect(() => entities.get('ent_1')).toThrow(
      'Invalid summary_json stored for encounter entity ent_1: ✖ Invalid input: expected string, received number\n  → at [0]'
    );
  });
});
