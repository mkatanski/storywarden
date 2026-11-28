import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { seedCombatService } from '../../../testing/combat-service-fixture';
import { createCombatDefinitions } from '../../../testing/combat-systems';

describe('CombatService', () => {
  it('starts combat, opens slots, and mirrors progression events', async () => {
    const { service, session, progression, eventLog, sessionId } = seedCombatService();

    const result = await service.execute(session, {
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

    expect(result.ok).toBe(true);
    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: 'pc_1',
      activeTurnNumber: 1,
      primaryCounter: {
        counterKey: 'round',
        value: 1
      },
      activeCombatantSlots: expect.arrayContaining([
        { slotKey: 'main', state: 'open' },
        { slotKey: 'response', state: 'open' }
      ])
    });
    expect(result.cadence.activeEncounter?.combatants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          combatantId: 'pc_1',
          subject: { kind: 'character', id: 'pc_1' }
        }),
        expect.objectContaining({
          combatantId: 'npc_1',
          subject: { kind: 'encounter_entity', id: 'npc_1' }
        })
      ])
    );
    expect(progression.listBySession(sessionId).map((record) => record.kind)).toEqual([
      'combat_started',
      'combatant_added',
      'combatant_added',
      'initiative_order_set',
      'round_advanced',
      'turn_started',
      'action_slot_opened',
      'action_slot_opened'
    ]);
    expect(eventLog.listRecent(sessionId, 1)[0]).toMatchObject({
      kind: 'progression_committed'
    });
  });

  it('uses the first module-defined counter as the encounter primary counter', async () => {
    const { service, session } = seedCombatService({
      definitions: createCombatDefinitions({
        counters: [{ id: 'exchange' }, { id: 'round' }]
      })
    });

    const result = await service.execute(session, {
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'exchange',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });

    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      primaryCounter: {
        counterKey: 'exchange',
        value: 1
      }
    });
  });

  it('clears the active combatant and its slots when that combatant is removed', async () => {
    const { service, session } = seedCombatService();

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

    const result = await service.execute(session, {
      kind: 'remove_combatant',
      encounterId: 'enc_1',
      combatantId: 'pc_1'
    });

    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: null,
      activeCombatantSlots: []
    });
    expect(result.cadence.activeEncounter?.combatants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          combatantId: 'pc_1',
          participationStatus: 'removed'
        })
      ])
    );
  });

  it('records an added combatant with its roster fields only', async () => {
    const { service, session, progression, sessionId } = seedCombatService();

    await service.execute(session, {
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' }
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });
    await service.execute(session, {
      kind: 'add_combatant',
      encounterId: 'enc_1',
      combatantId: 'npc_1',
      displayName: 'Bandit',
      subject: { kind: 'encounter_entity', id: 'npc_1' },
      sideKey: 'foes'
    });

    expect(
      progression
        .listBySession(sessionId)
        .filter((record) => record.kind === 'combatant_added')
        .map((record) => record.payload)
    ).toEqual([
      {
        combatantId: 'pc_1',
        displayName: 'Nim',
        subject: { kind: 'character', id: 'pc_1' }
      },
      {
        combatantId: 'npc_1',
        displayName: 'Bandit',
        subject: { kind: 'encounter_entity', id: 'npc_1' },
        sideKey: 'foes'
      }
    ]);
  });
});
