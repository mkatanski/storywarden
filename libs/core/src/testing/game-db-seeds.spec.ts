import { describe, expect, it } from 'vitest';
import { createDatabase } from '../database/database';
import { runMigrations } from '../database/migration-runner';
import { seedCampaign, seedEncounter, seedSession } from './game-db-seeds';

function migratedDatabase() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  return db;
}

describe('game database seeds', () => {
  it('writes a campaign with defaults and an open session of it', () => {
    const db = migratedDatabase();

    const campaignId = seedCampaign(db);
    const sessionId = seedSession(db, { campaignId });

    expect(
      db
        .prepare(
          `SELECT name, play_mode AS playMode, system_module_id AS systemModuleId,
             system_module_version AS systemModuleVersion, locale,
             active_policy_version AS activePolicyVersion
           FROM campaigns WHERE id = ?`
        )
        .get(campaignId)
    ).toEqual({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });
    expect(
      db
        .prepare('SELECT campaign_id AS campaignId, title, status FROM sessions WHERE id = ?')
        .get(sessionId)
    ).toEqual({ campaignId, title: 'Session 1', status: 'open' });
  });

  it('keeps the ids and columns it is given', () => {
    const db = migratedDatabase();

    expect(seedCampaign(db, { id: 'campaign_1', systemModuleVersion: '1.0.0' })).toBe('campaign_1');
    expect(seedSession(db, { campaignId: 'campaign_1', id: 'session_1', title: 'Opening' })).toBe(
      'session_1'
    );
  });

  it('refuses a session of a missing campaign and a second open session', () => {
    const db = migratedDatabase();
    const campaignId = seedCampaign(db);
    seedSession(db, { campaignId });

    expect(() => seedSession(db, { campaignId: 'missing' })).toThrow(/FOREIGN KEY/);
    expect(() => seedSession(db, { campaignId })).toThrow(/UNIQUE/);
  });

  it('writes an encounter of a session, active unless it says otherwise, and refuses one of a missing session', () => {
    const db = migratedDatabase();
    const sessionId = seedSession(db, { campaignId: seedCampaign(db) });

    const encounterId = seedEncounter(db, { sessionId });

    expect(seedEncounter(db, { sessionId, id: 'enc_1', status: 'ended' })).toBe('enc_1');
    expect(
      db.prepare('SELECT status FROM encounter_states WHERE encounter_id = ?').pluck().get('enc_1')
    ).toBe('ended');
    expect(
      db
        .prepare(
          'SELECT session_id AS sessionId, status FROM encounter_states WHERE encounter_id = ?'
        )
        .get(encounterId)
    ).toEqual({ sessionId, status: 'active' });
    expect(() => seedEncounter(db, { sessionId: 'missing' })).toThrow(/FOREIGN KEY/);
  });
});
