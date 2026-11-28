import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { CombatCommand } from '../../../domain/combat.types';
import { seedCombatService } from '../../../testing/combat-service-fixture';

type StartCombatCommand = Extract<CombatCommand, { kind: 'start_combat' }>;

const nim = {
  combatantId: 'pc_1',
  displayName: 'Nim',
  subject: { kind: 'character', id: 'pc_1' }
} as const;
const bandit = {
  combatantId: 'npc_1',
  displayName: 'Bandit',
  subject: { kind: 'encounter_entity', id: 'npc_1' }
} as const;

/** Nim and the bandit, Nim active: Nim gets the `main` and `response` slots. */
const startCombat: StartCombatCommand = {
  kind: 'start_combat',
  encounterId: 'enc_1',
  counterKey: 'round',
  combatants: [nim, bandit],
  initiativeOrder: [
    { combatantId: 'pc_1', rank: 1 },
    { combatantId: 'npc_1', rank: 2 }
  ],
  activeCombatantId: 'pc_1'
};

describe('CombatService encounter roster', () => {
  it.each<[string, CombatCommand]>([
    [
      'add_combatant',
      {
        kind: 'add_combatant',
        encounterId: 'enc_1',
        combatantId: 'npc_2',
        displayName: 'Archer',
        subject: { kind: 'encounter_entity', id: 'npc_2' }
      }
    ],
    ['remove_combatant', { kind: 'remove_combatant', encounterId: 'enc_1', combatantId: 'npc_1' }],
    [
      'set_initiative_order',
      {
        kind: 'set_initiative_order',
        encounterId: 'enc_1',
        order: [
          { combatantId: 'npc_1', rank: 1 },
          { combatantId: 'pc_1', rank: 2 }
        ]
      }
    ]
  ])('keeps the action slots of the combatants that stay after %s', async (_kind, command) => {
    const { service, session, combatState } = seedCombatService();

    await service.execute(session, startCombat);
    await service.execute(session, {
      kind: 'consume_action_slot',
      encounterId: 'enc_1',
      combatantId: 'pc_1',
      slotKey: 'main'
    });
    await service.execute(session, command);

    expect(combatState.listCombatantSlots('enc_1', 'pc_1')).toEqual([
      { slotKey: 'main', state: 'consumed' },
      { slotKey: 'response', state: 'open' }
    ]);
    await expect(
      service.execute(session, {
        kind: 'consume_action_slot',
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'response'
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it('rejects a start_combat roster that names a combatant id twice, and commits nothing', async () => {
    const { service, session, progression, sessionId } = seedCombatService();

    await expect(
      service.execute(session, {
        ...startCombat,
        combatants: [nim, { ...bandit, combatantId: 'pc_1' }],
        initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }]
      })
    ).rejects.toThrow('Duplicate combatant id in the start_combat roster: pc_1');
    expect(progression.listBySession(sessionId)).toEqual([]);
  });

  it('rejects start_combat with the id of an active or ended encounter, and commits nothing', async () => {
    const { service, session, progression, combatState, sessionId } = seedCombatService();

    await service.execute(session, startCombat);
    const recordCount = progression.listBySession(sessionId).length;

    await expect(service.execute(session, startCombat)).rejects.toThrow(
      'Encounter already exists: enc_1'
    );

    await service.execute(session, { kind: 'end_combat', encounterId: 'enc_1' });
    const endedRecordCount = progression.listBySession(sessionId).length;

    expect(endedRecordCount).toBe(recordCount + 1);
    await expect(service.execute(session, startCombat)).rejects.toThrow(
      'Encounter already exists: enc_1'
    );
    expect(progression.listBySession(sessionId)).toHaveLength(endedRecordCount);
    expect(combatState.getEncounter('enc_1')).toMatchObject({ status: 'ended' });
  });

  it.each<[string, CombatCommand[]]>([
    ['an active combatant', []],
    [
      'a removed combatant',
      [{ kind: 'remove_combatant', encounterId: 'enc_1', combatantId: 'npc_1' }]
    ]
  ])(
    'rejects add_combatant with the id of %s in the encounter, and commits nothing',
    async (_status, before) => {
      const { service, session, progression, sessionId } = seedCombatService();

      await service.execute(session, startCombat);
      for (const command of before) {
        await service.execute(session, command);
      }
      const recordCount = progression.listBySession(sessionId).length;

      await expect(
        service.execute(session, {
          kind: 'add_combatant',
          encounterId: 'enc_1',
          combatantId: 'npc_1',
          displayName: 'Second bandit',
          subject: { kind: 'encounter_entity', id: 'npc_2' }
        })
      ).rejects.toThrow('Encounter enc_1 already has a combatant with id npc_1');
      expect(progression.listBySession(sessionId)).toHaveLength(recordCount);
    }
  );
});
