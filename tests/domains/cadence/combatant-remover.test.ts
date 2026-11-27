import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { SqliteCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';
import { CombatantRemover } from '#domains/cadence/combatant-remover.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { createDatabase, runInTransaction, runMigrations } from '#infra/db/database.js';

const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;
const hero = { kind: 'character', id: 'pc_1' } as const;

function combatant(combatantId: string, subject: typeof wolf | typeof hero) {
  return {
    combatantId,
    subject,
    displayName: combatantId,
    sideKey: null,
    participationStatus: 'active' as const,
    initiativeRank: null,
    initiativeScore: null,
    tieBreaker: null
  };
}

/**
 * An encounter with the hero and the wolf as combatants, each with an open main slot. The roster
 * keys are deferred foreign keys, so `remove` runs in a transaction, as the encounter tools do.
 */
function createEncounter(activeCombatantId: string | null) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaignId = new SqliteCampaignRepository(db).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });
  const state = new SqliteCadenceStateRepository(db);
  const encounter = {
    encounterId: 'enc_1',
    sessionId,
    status: 'active' as const,
    activeCombatantId: null,
    activeTurnNumber: 1,
    initiativeOrderVersion: null
  };

  state.upsertEncounter(encounter);
  state.replaceCombatants('enc_1', [combatant('hero', hero), combatant('wolf', wolf)]);
  state.replaceCombatantSlots('enc_1', 'hero', [{ slotKey: 'main', state: 'open' }]);
  state.replaceCombatantSlots('enc_1', 'wolf', [{ slotKey: 'main', state: 'open' }]);
  state.upsertEncounter({ ...encounter, activeCombatantId });

  const remover = new CombatantRemover(state);
  const remove = (
    encounterId: string,
    subject: { kind: 'character' | 'encounter_entity'; id: string }
  ) => runInTransaction(db, () => remover.removeSubjectCombatants(encounterId, subject));

  return { state, remove };
}

describe('CombatantRemover', () => {
  it("removes the subject's combatants and their slots, and keeps the other combatants", () => {
    const { state, remove } = createEncounter('hero');

    expect(remove('enc_1', wolf)).toEqual(['wolf']);
    expect(state.listEncounterCombatants('enc_1').map((entry) => entry.combatantId)).toEqual([
      'hero'
    ]);
    expect(state.listCombatantSlots('enc_1', 'wolf')).toEqual([]);
    expect(state.listCombatantSlots('enc_1', 'hero')).toEqual([{ slotKey: 'main', state: 'open' }]);
    expect(state.getEncounter('enc_1')?.activeCombatantId).toBe('hero');
  });

  it('clears the active combatant when it was removed', () => {
    const { state, remove } = createEncounter('wolf');

    expect(remove('enc_1', wolf)).toEqual(['wolf']);
    expect(state.getEncounter('enc_1')?.activeCombatantId).toBeNull();
  });

  it('removes nothing for a subject without combatants, or an unknown encounter', () => {
    const { state, remove } = createEncounter(null);

    expect(remove('enc_1', { kind: 'encounter_entity', id: 'bear' })).toEqual([]);
    expect(remove('enc_missing', wolf)).toEqual([]);
    expect(state.listEncounterCombatants('enc_1')).toHaveLength(2);
  });
});
