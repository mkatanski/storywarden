import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { seedCombatService } from '../../testing/combat-service-fixture';

describe('CombatService', () => {
  it('derives elapsed-time expiry contexts when time advances', async () => {
    const { service, session, effectService } = seedCombatService();

    await service.execute(session, {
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
    expect(effectService.expireEffects).toHaveBeenCalledWith(session, {
      effectStateIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    });
  });

  it('derives round-expiry contexts using combatant subjects from cadence state', async () => {
    const { service, session, effectService } = seedCombatService();

    await service.execute(session, {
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

    await service.execute(session, {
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
    const { service, session, recoveryService, combatState, progression, sessionId } =
      seedCombatService();

    const travelResult = await service.execute(session, {
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });

    expect(travelResult.cadence.activeTravel).toEqual({ paceId: 'steady' });

    await service.execute(session, {
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    });

    const result = await service.execute(session, {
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
    expect(combatState.getActiveRestState(sessionId)).toBeNull();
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
    expect(recoveryService.applyRecovery).toHaveBeenCalledWith(session, {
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
    const { service, session, progression, combatState, eventLog, sessionId } = seedCombatService({
      definitions: {
        counters: [],
        actionSlots: [],
        travelPaces: [{ id: 'steady' }],
        restKinds: [],
        initiative: undefined
      }
    });

    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      throw new Error('event log unavailable');
    });

    await expect(
      service.execute(session, {
        kind: 'advance_time',
        unit: 'minute',
        amount: 10
      })
    ).rejects.toThrow(/event log unavailable/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(combatState.getSession(sessionId)).toBeNull();
  });
});
