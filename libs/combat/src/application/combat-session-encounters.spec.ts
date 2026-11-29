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
  it('includes the encounters a session started, ended ones too', () => {
    const { encounters, ashfall, emberfall } = seedEncounters();

    expect(encounters.includes(ashfall, 'enc_ashfall')).toBe(true);
    expect(encounters.includes(emberfall, 'enc_emberfall')).toBe(true);
  });

  it("includes neither another session's encounter nor an unknown one", () => {
    const { encounters, ashfall } = seedEncounters();

    expect(encounters.includes(ashfall, 'enc_emberfall')).toBe(false);
    expect(encounters.includes(ashfall, 'enc_unknown')).toBe(false);
  });
});
