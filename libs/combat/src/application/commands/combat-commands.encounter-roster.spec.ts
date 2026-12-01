import { afterEach, describe, it } from 'vitest';
import { EncounterEntityRepository } from '@storywarden/characters';
import { runInTransaction } from '@storywarden/core/database';
import { expect } from '@storywarden/shared/testing';
import { CombatantRemover } from '../combatant-remover';
import type { CombatCommand } from '../../domain/combat.types';
import { closeCombat, openCombat } from '../../testing/combat-fixture';

type StartCombatData = Extract<CombatCommand, { kind: 'start_combat' }>;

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
const startCombat: StartCombatData = {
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

const removedMessage = (entityId: string) =>
  `Encounter entity was removed: ${entityId}. A removed entity takes no further part in play; ` +
  'to bring the creature back, instantiate it again as a new encounter entity.';

afterEach(closeCombat);

describe('combat commands on the encounter roster', () => {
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
    const { execute, session, combatState } = await openCombat();

    await execute(session, startCombat);
    await execute(session, {
      kind: 'consume_action_slot',
      encounterId: 'enc_1',
      combatantId: 'pc_1',
      slotKey: 'main'
    });
    await execute(session, command);

    expect(combatState.listCombatantSlots('enc_1', 'pc_1')).toEqual([
      { slotKey: 'main', state: 'consumed' },
      { slotKey: 'response', state: 'open' }
    ]);
    await expect(
      execute(session, {
        kind: 'consume_action_slot',
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'response'
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it('rejects a start_combat roster that names a combatant id twice, and commits nothing', async () => {
    const { execute, session, progression, sessionId } = await openCombat();

    await expect(
      execute(session, {
        ...startCombat,
        combatants: [nim, { ...bandit, combatantId: 'pc_1' }],
        initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }]
      })
    ).rejects.toThrow('Duplicate combatant id in the start_combat roster: pc_1');
    expect(progression.listBySession(sessionId)).toEqual([]);
  });

  it('rejects start_combat with the id of an active or ended encounter, and commits nothing', async () => {
    const { execute, session, progression, combatState, sessionId } = await openCombat();

    await execute(session, startCombat);
    const recordCount = progression.listBySession(sessionId).length;

    await expect(execute(session, startCombat)).rejects.toThrow('Encounter already exists: enc_1');

    await execute(session, { kind: 'end_combat', encounterId: 'enc_1' });
    const endedRecordCount = progression.listBySession(sessionId).length;

    expect(endedRecordCount).toBe(recordCount + 1);
    await expect(execute(session, startCombat)).rejects.toThrow('Encounter already exists: enc_1');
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
      const { execute, session, progression, sessionId } = await openCombat();

      await execute(session, startCombat);
      for (const command of before) {
        await execute(session, command);
      }
      const recordCount = progression.listBySession(sessionId).length;

      await expect(
        execute(session, {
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

  it('keeps the combatants characters removed out of the roster, and lets their id join again', async () => {
    const { execute, session, combatState, progression, sessionId, db, moduleRef } =
      await openCombat();
    const rosterIds = () =>
      combatState
        .listEncounterCombatants('enc_1')
        .map((combatant) => combatant.combatantId)
        .toSorted();

    await execute(session, startCombat);
    // Characters removes an encounter entity's combatants in its own transaction.
    runInTransaction(db, () =>
      moduleRef.get(CombatantRemover).removeSubjectCombatants(session, session.turn, bandit.subject)
    );
    expect(progression.listBySession(sessionId).at(-1)).toMatchObject({
      kind: 'combatants_detached',
      scopeId: 'enc_1',
      payload: { combatantIds: ['npc_1'], activeCombatantCleared: false }
    });
    await execute(session, {
      kind: 'set_initiative_order',
      encounterId: 'enc_1',
      order: [{ combatantId: 'pc_1', rank: 1 }]
    });

    expect(rosterIds()).toEqual(['pc_1']);
    await expect(
      execute(session, {
        kind: 'start_combat_turn',
        encounterId: 'enc_1',
        combatantId: 'npc_1',
        turnNumber: 2
      })
    ).rejects.toThrow('Encounter combatant not found: npc_1');
    await expect(
      execute(session, { kind: 'add_combatant', encounterId: 'enc_1', ...bandit })
    ).resolves.toMatchObject({ ok: true });
    expect(rosterIds()).toEqual(['npc_1', 'pc_1']);
  });

  it('keeps the active place empty when the removed active combatant joins again', async () => {
    const { execute, session, combatState, db, moduleRef } = await openCombat();

    await execute(session, startCombat);
    await execute(session, {
      kind: 'start_combat_turn',
      encounterId: 'enc_1',
      combatantId: 'npc_1',
      turnNumber: 2
    });
    runInTransaction(db, () =>
      moduleRef.get(CombatantRemover).removeSubjectCombatants(session, session.turn, bandit.subject)
    );
    await execute(session, { kind: 'add_combatant', encounterId: 'enc_1', ...bandit });

    await expect(
      execute(session, { kind: 'remove_combatant', encounterId: 'enc_1', combatantId: 'pc_1' })
    ).resolves.toMatchObject({
      cadence: { activeEncounter: { activeCombatantId: null, activeTurnNumber: 2 } }
    });
    expect(combatState.getEncounter('enc_1')).toMatchObject({
      activeCombatantId: null,
      activeTurnNumber: 2
    });
  });

  it('refuses start_combat with an encounter entity the session removed, and commits nothing', async () => {
    const { execute, session, moduleRef, progression, combatState, eventLog, sessionId } =
      await openCombat();
    const eventsBefore = eventLog.listRecent(sessionId, 50);

    moduleRef.get(EncounterEntityRepository).markRemoved('npc_1');

    await expect(execute(session, startCombat)).rejects.toThrow(removedMessage('npc_1'));
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(combatState.getEncounter('enc_1')).toBeNull();
    expect(eventLog.listRecent(sessionId, 50)).toEqual(eventsBefore);
  });

  it('refuses add_combatant with an encounter entity the session removed, and commits nothing', async () => {
    const { execute, session, moduleRef, progression, combatState, eventLog, sessionId } =
      await openCombat();

    await execute(session, startCombat);
    moduleRef.get(EncounterEntityRepository).markRemoved('npc_2');
    const recordsBefore = progression.listBySession(sessionId);
    const eventsBefore = eventLog.listRecent(sessionId, 50);

    await expect(
      execute(session, {
        kind: 'add_combatant',
        encounterId: 'enc_1',
        combatantId: 'npc_2',
        displayName: 'Archer',
        subject: { kind: 'encounter_entity', id: 'npc_2' }
      })
    ).rejects.toThrow(removedMessage('npc_2'));
    expect(progression.listBySession(sessionId)).toEqual(recordsBefore);
    expect(eventLog.listRecent(sessionId, 50)).toEqual(eventsBefore);
    expect(
      combatState
        .listEncounterCombatants('enc_1')
        .map((combatant) => combatant.combatantId)
        .toSorted()
    ).toEqual(['npc_1', 'pc_1']);
  });

  it('replays a stored combat that still holds a removed encounter entity, and changes it', async () => {
    const { execute, session, moduleRef, combatState } = await openCombat();

    await execute(session, startCombat);
    // The entity's removal skipped its combatant, as a database written before a removal took an
    // entity's combatants out of combat holds it. Replaying the records checks no subject.
    moduleRef.get(EncounterEntityRepository).markRemoved('npc_1');

    await expect(
      execute(session, { kind: 'remove_combatant', encounterId: 'enc_1', combatantId: 'npc_1' })
    ).resolves.toMatchObject({ ok: true });
    expect(
      combatState
        .listEncounterCombatants('enc_1')
        .map(({ combatantId, participationStatus }) => ({ combatantId, participationStatus }))
    ).toEqual([
      { combatantId: 'pc_1', participationStatus: 'active' },
      { combatantId: 'npc_1', participationStatus: 'removed' }
    ]);
  });
});
