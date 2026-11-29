import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, seedSession } from '@storywarden/core/testing';
import { DrizzleCombatStateRepository } from '../infrastructure/persistence/drizzle-combat-state.repository';
import { CombatSessionEncounters } from './combat-session-encounters';

/** Two campaigns' sessions, each with an encounter in the projected state, one of them ended. */
function seedEncounters() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const state = new DrizzleCombatStateRepository(drizzleDatabaseOn(db));
  const ashfall = seedSession(db, { campaignId: seedCampaign(db, { name: 'Ashfall' }) });
  const emberfall = seedSession(db, { campaignId: seedCampaign(db, { name: 'Emberfall' }) });
  const encounter = (encounterId: string, sessionId: string, status: 'active' | 'ended') => {
    state.upsertEncounter({
      encounterId,
      sessionId,
      status,
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: null
    });
  };

  encounter('enc_ashfall', ashfall, 'ended');
  encounter('enc_emberfall', emberfall, 'active');

  return { encounters: new CombatSessionEncounters(state), ashfall, emberfall };
}

describe('CombatSessionEncounters', () => {
  it('finds the session that started an encounter, and whether it is still going', () => {
    const { encounters, ashfall, emberfall } = seedEncounters();

    expect(encounters.find('enc_ashfall')).toEqual({ sessionId: ashfall, status: 'ended' });
    expect(encounters.find('enc_emberfall')).toEqual({ sessionId: emberfall, status: 'active' });
  });

  it('finds no encounter no session started', () => {
    expect(seedEncounters().encounters.find('enc_unknown')).toBeNull();
  });
});
