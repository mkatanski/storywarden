import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { SqliteProgressionRepository } from '#domains/cadence/progression-repository.js';
import { SqliteCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';

describe('progression and cadence repositories', () => {
  it('stores session-local progression sequences and cadence read models', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const turns = new SqliteTurnRepository(db);
    const progression = new SqliteProgressionRepository(db);
    const cadenceState = new SqliteCadenceStateRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const records = progression.appendBatch({
      sessionId,
      originTurnId: turn.id,
      originPolicyVersionId: 1,
      records: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'combat_started',
          payload: { encounterId: 'enc_1' }
        },
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'round_advanced',
          payload: {
            counterKey: 'round',
            amount: 1
          }
        }
      ]
    });

    cadenceState.upsertSession({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: records.at(-1)?.sequence ?? 0
    });
    cadenceState.addElapsed({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      amount: 10
    });
    cadenceState.setCounter({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });

    expect(records.map((record) => record.sequence)).toEqual([1, 2]);
    expect(records.map((record) => record.createdAt)).toEqual(
      progression.listBySession(sessionId).map((record) => record.createdAt)
    );
    expect(records[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(progression.listBySession(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'combat_started',
          originTurnId: turn.id
        }),
        expect.objectContaining({
          kind: 'round_advanced',
          originPolicyVersionId: 1
        })
      ])
    );
    expect(cadenceState.getSession(sessionId)).toEqual({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: 2
    });
    expect(
      cadenceState.getElapsed({
        scopeType: 'session',
        scopeId: sessionId,
        unit: 'minute'
      })
    ).toEqual({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      totalAmount: 10
    });
    expect(
      cadenceState.getCounter({
        scopeType: 'encounter',
        scopeId: 'enc_1',
        counterKey: 'round'
      })
    ).toEqual({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });
  });

  it('replaces a roster by deleting only the combatants that leave, with their action slots', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaignId = new SqliteCampaignRepository(db).create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });
    const cadenceState = new SqliteCadenceStateRepository(db);
    const combatant = (combatantId: string) => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus: 'active' as const,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });
    const encounter = {
      encounterId: 'enc_1',
      sessionId,
      status: 'active' as const,
      activeCombatantId: null,
      activeTurnNumber: 1,
      initiativeOrderVersion: null
    };

    cadenceState.upsertEncounter(encounter);
    cadenceState.replaceCombatants('enc_1', [combatant('hero'), combatant('wolf')]);
    cadenceState.replaceCombatantSlots('enc_1', 'hero', [{ slotKey: 'main', state: 'consumed' }]);
    cadenceState.replaceCombatantSlots('enc_1', 'wolf', [{ slotKey: 'main', state: 'open' }]);
    cadenceState.upsertEncounter({ ...encounter, activeCombatantId: 'hero' });

    // Outside a transaction, so the active combatant's deferred key is checked at each statement.
    cadenceState.replaceCombatants('enc_1', [{ ...combatant('hero'), initiativeRank: 1 }]);

    expect(cadenceState.listEncounterCombatants('enc_1')).toEqual([
      { ...combatant('hero'), encounterId: 'enc_1', initiativeRank: 1 }
    ]);
    expect(cadenceState.listCombatantSlots('enc_1', 'hero')).toEqual([
      { slotKey: 'main', state: 'consumed' }
    ]);
    expect(cadenceState.listCombatantSlots('enc_1', 'wolf')).toEqual([]);
  });

  it('refuses a roster that names a combatant id twice, and leaves the roster as it was', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaignId = new SqliteCampaignRepository(db).create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });
    const cadenceState = new SqliteCadenceStateRepository(db);
    const combatant = (combatantId: string, participationStatus: 'active' | 'removed') => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });

    cadenceState.upsertEncounter({
      encounterId: 'enc_1',
      sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 1,
      initiativeOrderVersion: null
    });
    cadenceState.replaceCombatants('enc_1', [
      combatant('hero', 'removed'),
      combatant('wolf', 'active')
    ]);
    cadenceState.replaceCombatantSlots('enc_1', 'wolf', [{ slotKey: 'main', state: 'open' }]);

    // Appending a second `hero`, as a combatant_added record that bypassed the guards would.
    expect(() => {
      cadenceState.replaceCombatants('enc_1', [
        combatant('hero', 'removed'),
        combatant('wolf', 'active'),
        combatant('hero', 'active')
      ]);
    }).toThrow('Encounter enc_1 roster repeats the combatant id hero');
    expect(cadenceState.listEncounterCombatants('enc_1')).toEqual([
      { ...combatant('hero', 'removed'), encounterId: 'enc_1' },
      { ...combatant('wolf', 'active'), encounterId: 'enc_1' }
    ]);
    expect(cadenceState.listCombatantSlots('enc_1', 'wolf')).toEqual([
      { slotKey: 'main', state: 'open' }
    ]);
  });

  it('enforces encounter roster membership for active combatants and slot rows', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const cadenceState = new SqliteCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    cadenceState.upsertEncounter({
      encounterId: 'enc_1',
      sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: null
    });

    expect(() => {
      cadenceState.upsertEncounter({
        encounterId: 'enc_2',
        sessionId,
        status: 'active',
        activeCombatantId: 'ghost',
        activeTurnNumber: 1,
        initiativeOrderVersion: null
      });
    }).toThrow();

    expect(() => {
      cadenceState.replaceCombatantSlots('enc_1', 'ghost', [
        {
          slotKey: 'main',
          state: 'open'
        }
      ]);
    }).toThrow();
  });
});
