import { describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { SqliteProgressionRepository } from '#domains/cadence/progression-repository.js';
import { SqliteCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';
import { CadenceService } from '#domains/cadence/service.js';
import type { CadenceStateStub } from './projector-stub.js';
import { seedCadenceService } from './support.js';

describe('CadenceService', () => {
  it('derives elapsed-time expiry contexts when time advances', async () => {
    const { service, effectService } = seedCadenceService();

    await service.execute({
      kind: 'advance_time',
      unit: 'minute',
      amount: 10
    });

    expect(effectService.evaluateEffectExpiry).toHaveBeenCalledWith({
      subject: { kind: 'character', id: 'pc_1' },
      context: {
        kind: 'elapsed_time',
        unit: 'minute',
        amount: 10
      }
    });
    expect(effectService.expireEffects).toHaveBeenCalledWith({
      effectStateIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    });
  });

  it('derives round-expiry contexts using combatant subjects from cadence state', async () => {
    const { service, effectService } = seedCadenceService();

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' },
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    effectService.evaluateEffectExpiry.mockClear();
    effectService.expireEffects.mockClear();

    await service.execute({
      kind: 'advance_round',
      encounterId: 'enc_1',
      counterKey: 'round',
      amount: 1
    });

    expect(effectService.evaluateEffectExpiry).toHaveBeenCalledTimes(2);
    expect(effectService.evaluateEffectExpiry).toHaveBeenNthCalledWith(1, {
      subject: { kind: 'character', id: 'pc_1' },
      context: {
        kind: 'step_advanced',
        counter: 'round',
        amount: 1
      }
    });
    expect(effectService.evaluateEffectExpiry).toHaveBeenNthCalledWith(2, {
      subject: { kind: 'encounter_entity', id: 'npc_1' },
      context: {
        kind: 'step_advanced',
        counter: 'round',
        amount: 1
      }
    });
    expect(effectService.expireEffects).toHaveBeenCalledTimes(2);
  });

  it('tracks travel pace and completes rests with recovery application', async () => {
    const { service, recoveryService, cadenceState, progression, sessionId } = seedCadenceService();

    const travelResult = await service.execute({
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });

    expect(travelResult.cadence.activeTravel).toEqual({ paceId: 'steady' });

    await service.execute({
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    });

    const result = await service.execute({
      kind: 'complete_rest',
      restStateId: 'rest_1',
      elapsed: {
        unit: 'minute',
        amount: 10
      },
      interrupted: false
    });

    expect(result.derivedContexts).toEqual([
      {
        kind: 'recovery_completed',
        recoveryId: 'breather'
      }
    ]);
    expect(cadenceState.getActiveRestState(sessionId)).toBeNull();
    expect(progression.listBySession(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'rest_started',
          payload: expect.objectContaining({
            restStateId: 'rest_1',
            restKindId: 'breather',
            subjects: [{ kind: 'character', id: 'pc_1' }]
          })
        }),
        expect.objectContaining({
          kind: 'rest_completed',
          payload: expect.objectContaining({
            restStateId: 'rest_1',
            restKindId: 'breather',
            subjects: [{ kind: 'character', id: 'pc_1' }],
            completionRecoveries: ['breather']
          })
        })
      ])
    );
    expect(recoveryService.applyRecovery).toHaveBeenCalledWith({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: 'breather',
      context: {
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      },
      reasonCode: 'rest_completed'
    });
  });

  it('rolls back progression writes when the mirrored audit event append fails', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const turns = new SqliteTurnRepository(db);
    const progression = new SqliteProgressionRepository(db);
    const cadenceState = new SqliteCadenceStateRepository(db) as CadenceStateStub;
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
    const service = new CadenceService({
      sessionId,
      progression,
      cadenceState,
      projector: {
        applyRecords() {
          return undefined;
        },
        buildSnapshot() {
          return {
            activeEncounter: null,
            activeTravel: null,
            activeRest: null,
            elapsed: [],
            counters: []
          };
        }
      },
      cadenceDefinitions: {
        counters: [],
        actionSlots: [],
        travelPaces: [{ id: 'steady' }],
        restKinds: [],
        initiative: undefined
      },
      eventLog: {
        append() {
          throw new Error('event log unavailable');
        }
      },
      listCharacterIds: () => ['pc_1'],
      effectService: {
        evaluateEffectExpiry() {
          return {
            expiringEffectIds: [],
            durationUpdates: []
          };
        },
        expireEffects() {
          return {
            expiredEffectIds: [],
            durationUpdates: [],
            reasonCode: 'cadence_progressed'
          };
        }
      },
      recoveryService: {
        applyRecovery() {
          return {
            subject: { kind: 'character', id: 'pc_1' },
            recoveryId: 'breather',
            reasonCode: 'rest_completed',
            resourceChanges: [],
            effectChanges: []
          };
        }
      },
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      transaction: <T>(work: () => T) => db.transaction(work)()
    });

    await expect(
      service.execute({
        kind: 'advance_time',
        unit: 'minute',
        amount: 10
      })
    ).rejects.toThrow(/event log unavailable/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(cadenceState.getSession(sessionId)).toBeNull();
  });
});
