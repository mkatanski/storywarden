import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createProgressionRepository } from '../../src/db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';

describe('progression and cadence repositories', () => {
  it('stores session-local progression sequences and cadence read models', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const progression = createProgressionRepository(db);
    const cadenceState = createCadenceStateRepository(db);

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

  it('enforces encounter roster membership for active combatants and slot rows', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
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
