import { afterEach, describe, it, vi } from 'vitest';
import { EncounterEntityRepository } from '@storywarden/characters';
import { expect } from '@storywarden/shared/testing';
import { closeCombat, openCombat } from '../../testing/combat-fixture';

afterEach(closeCombat);

describe('combat command side effects', () => {
  it("derives elapsed-time expiry contexts for the campaign's characters, then the session's active encounter entities, when time advances", async () => {
    const { execute, session, effectService, db, moduleRef } = await openCombat();
    // Instantiated at one time, the entities come by id. `wolf_2` was removed and left play.
    db.prepare('UPDATE instantiated_encounter_entities SET created_at = ?').run(
      '2026-04-19 10:00:00'
    );
    moduleRef.get<EncounterEntityRepository>(EncounterEntityRepository).markRemoved('wolf_2');

    await execute(session, {
      kind: 'advance_time',
      unit: 'minute',
      amount: 10
    });

    const context = { kind: 'elapsed_time', unit: 'minute', amount: 10 };

    expect(effectService.evaluateEffectExpiry.mock.calls).toEqual([
      [{ subject: { kind: 'character', id: 'pc_1' }, context }],
      [{ subject: { kind: 'encounter_entity', id: 'npc_1' }, context }],
      [{ subject: { kind: 'encounter_entity', id: 'npc_2' }, context }],
      [{ subject: { kind: 'encounter_entity', id: 'ogre_1' }, context }],
      [{ subject: { kind: 'encounter_entity', id: 'wolf_1' }, context }]
    ]);
    expect(effectService.expireEffects).toHaveBeenCalledTimes(5);
    expect(effectService.expireEffects).toHaveBeenCalledWith(session, {
      effectStateIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    });
  });

  it('derives round-expiry contexts using combatant subjects from combat state', async () => {
    const { execute, session, effectService } = await openCombat();

    await execute(session, {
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

    await execute(session, {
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
    const { execute, session, recoveryService, combatState, progression, sessionId } =
      await openCombat();

    const travelResult = await execute(session, {
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });

    expect(travelResult.cadence.activeTravel).toEqual({ paceId: 'steady' });

    await execute(session, {
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    });

    const result = await execute(session, {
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
    const { execute, session, progression, combatState, eventLog, sessionId } = await openCombat({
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
      execute(session, {
        kind: 'advance_time',
        unit: 'minute',
        amount: 10
      })
    ).rejects.toThrow(/event log unavailable/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(combatState.getSession(sessionId)).toBeNull();
  });
});
