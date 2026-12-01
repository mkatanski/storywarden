import { afterEach, describe, it } from 'vitest';
import { RemoveEncounterEntityCommand } from '@storywarden/characters';
import { combatCommandFor, type CombatCommand } from '@storywarden/combat';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { closeLiveSessionContexts, openLiveSessionContext } from './testing/live-session-context';

afterEach(closeLiveSessionContexts);

type Row = Record<string, unknown>;

/**
 * A live session of the default campaign (`example-fantasy@0.2.0`) whose encounter `enc_1` has a
 * wolf, an encounter entity of the session with 11 hit points, as its only and active combatant,
 * started in a turn of the session. `turn` is that turn; the live session's own value has no turn,
 * since no GM turn runs. `records` and `combatantIds` read what combat stored, `inCombat` runs a
 * combat command in `turn`, and `startTurn` starts a later turn of the session.
 */
async function openSessionWithWolfInCombat() {
  const context = await openLiveSessionContext();
  const { commandBus, storage, session } = context;
  const { campaignId, system, sessionId } = session;
  const started = storage.turns.start({ sessionId, policyVersionId: 1 });
  const turn: TurnMetadata = { turnId: started.id, policyVersionId: 1 };
  const wolf = storage.characters.encounterEntities.create({
    sessionId,
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Wolf',
    summary: ['Beast'],
    moduleState: {},
    status: 'active'
  });
  const subject = { kind: 'encounter_entity', id: wolf.id } as const;
  const inCombat = (command: CombatCommand) =>
    commandBus.execute(combatCommandFor({ campaignId, system, sessionId, turn }, command));

  await inCombat({
    kind: 'start_combat',
    encounterId: 'enc_1',
    counterKey: 'round',
    combatants: [{ combatantId: wolf.id, displayName: 'Wolf', subject }],
    initiativeOrder: [{ combatantId: wolf.id, rank: 1 }],
    activeCombatantId: wolf.id
  });
  storage.characters.runtimeSubjectResources.upsert({
    subject,
    resourceId: 'hp',
    currentValue: 11,
    maxValue: 11,
    visibility: 'public'
  });

  return {
    ...context,
    turn,
    wolf,
    subject,
    inCombat,
    startTurn: (): TurnMetadata => ({
      turnId: storage.turns.start({ sessionId, policyVersionId: 1 }).id,
      policyVersionId: 1
    }),
    records: () =>
      storage.db
        .prepare(
          `SELECT kind, scope_id AS scopeId, origin_turn_id AS originTurnId
           FROM progression_records WHERE session_id = ? ORDER BY sequence`
        )
        .all(sessionId) as Row[],
    combatantIds: (encounterId = 'enc_1') =>
      (
        storage.db
          .prepare('SELECT combatant_id FROM encounter_combatant_states WHERE encounter_id = ?')
          .all(encounterId) as Array<{ combatant_id: string }>
      ).map((row) => row.combatant_id)
  };
}

describe('ContextPortsModule', () => {
  it("removes an encounter entity's combatants through combat, in the turn of the removal", async () => {
    const { commandBus, storage, session, turn, wolf, records, combatantIds } =
      await openSessionWithWolfInCombat();
    let turnReads = 0;
    const inTurn: SessionContext = {
      campaignId: session.campaignId,
      system: session.system,
      sessionId: session.sessionId,
      get turn() {
        turnReads += 1;
        return turn;
      }
    };

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(inTurn, { entityId: wolf.id, reasonCode: 'fled' })
      )
    ).resolves.toEqual({ entityId: wolf.id, removedCombatantIds: [wolf.id] });

    // The combatants' record and the audit entry come from one read of the turn.
    expect(turnReads).toBe(1);
    expect(records().at(-1)).toEqual({
      kind: 'combatants_detached',
      scopeId: 'enc_1',
      originTurnId: turn.turnId
    });
    expect(storage.eventLog.listRecent(session.sessionId, 1)).toEqual([
      expect.objectContaining({ kind: 'encounter_entity_removed', turnId: turn.turnId })
    ]);
    expect(combatantIds()).toEqual([]);
    expect(storage.characters.encounterEntities.get(wolf.id)).toMatchObject({ status: 'removed' });
  });

  it("removes an encounter entity's combatants from every encounter of the session, one record per encounter", async () => {
    const {
      commandBus,
      storage,
      session,
      wolf,
      subject,
      inCombat,
      startTurn,
      records,
      combatantIds
    } = await openSessionWithWolfInCombat();
    // The wolf fled `enc_1`, which ended, and fights again in `enc_2` under the same combatant id.
    await inCombat({ kind: 'end_combat', encounterId: 'enc_1' });
    await inCombat({
      kind: 'start_combat',
      encounterId: 'enc_2',
      counterKey: 'round',
      combatants: [{ combatantId: wolf.id, displayName: 'Wolf', subject }],
      initiativeOrder: [{ combatantId: wolf.id, rank: 1 }],
      activeCombatantId: wolf.id
    });
    const removalTurn = startTurn();
    const recordCount = records().length;

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(
          { ...session, turn: removalTurn },
          { entityId: wolf.id, reasonCode: 'fled' }
        )
      )
    ).resolves.toEqual({ entityId: wolf.id, removedCombatantIds: [wolf.id, wolf.id] });

    expect(records().slice(recordCount)).toEqual([
      { kind: 'combatants_detached', scopeId: 'enc_1', originTurnId: removalTurn.turnId },
      { kind: 'combatants_detached', scopeId: 'enc_2', originTurnId: removalTurn.turnId }
    ]);
    expect(storage.eventLog.listRecent(session.sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_removed',
        payload: { entityId: wolf.id, removedCombatantIds: [wolf.id, wolf.id], reasonCode: 'fled' },
        turnId: removalTurn.turnId
      })
    ]);
    expect(combatantIds('enc_1')).toEqual([]);
    expect(combatantIds('enc_2')).toEqual([]);
    expect(storage.characters.encounterEntities.get(wolf.id)).toMatchObject({ status: 'removed' });
  });

  it('refuses to bring a removed encounter entity back into combat, and keeps changing the combat it left', async () => {
    const { commandBus, storage, session, turn, wolf, subject, inCombat, records, combatantIds } =
      await openSessionWithWolfInCombat();
    const removed = `Encounter entity was removed: ${wolf.id}.`;

    await commandBus.execute(
      new RemoveEncounterEntityCommand(
        { ...session, turn },
        { entityId: wolf.id, reasonCode: 'fled' }
      )
    );
    const recordsBefore = records();
    const eventsBefore = storage.eventLog.listRecent(session.sessionId, 50);

    await expect(
      inCombat({
        kind: 'add_combatant',
        encounterId: 'enc_1',
        combatantId: 'wolf_again',
        displayName: 'Wolf',
        subject
      })
    ).rejects.toThrow(removed);
    await expect(
      inCombat({
        kind: 'start_combat',
        encounterId: 'enc_2',
        counterKey: 'round',
        combatants: [{ combatantId: wolf.id, displayName: 'Wolf', subject }],
        initiativeOrder: [{ combatantId: wolf.id, rank: 1 }],
        activeCombatantId: wolf.id
      })
    ).rejects.toThrow(removed);
    expect(records()).toEqual(recordsBefore);
    expect(storage.eventLog.listRecent(session.sessionId, 50)).toEqual(eventsBefore);
    expect(combatantIds('enc_1')).toEqual([]);
    expect(combatantIds('enc_2')).toEqual([]);

    // The records of `enc_1` still name the wolf; replaying them checks no subject.
    await expect(inCombat({ kind: 'end_combat', encounterId: 'enc_1' })).resolves.toMatchObject({
      ok: true
    });
  });

  it('refuses to remove an encounter entity that is still in combat outside a turn, and writes nothing', async () => {
    const { commandBus, storage, session, wolf, subject, records, combatantIds } =
      await openSessionWithWolfInCombat();
    const recordsBefore = records();

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(session, { entityId: wolf.id, reasonCode: 'fled' })
      )
    ).rejects.toThrow(
      'Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.'
    );

    expect(storage.characters.encounterEntities.get(wolf.id)).toMatchObject({ status: 'active' });
    expect(storage.characters.runtimeSubjectResources.listBySubject(subject)).toEqual([
      expect.objectContaining({ resourceId: 'hp', currentValue: 11, maxValue: 11 })
    ]);
    expect(
      storage.eventLog.listRecent(session.sessionId, 50).map((entry) => entry.kind)
    ).not.toContain('encounter_entity_removed');
    expect(records()).toEqual(recordsBefore);
    expect(combatantIds()).toEqual([wolf.id]);
  });

  it("refuses to remove another session's encounter entity, and leaves that session's combat as it was", async () => {
    const { commandBus, storage, session, wolf, subject, records, combatantIds } =
      await openSessionWithWolfInCombat();
    const otherCampaignId = seedCampaign(storage.db, { name: 'Emberfall' });
    const otherSessionId = seedSession(storage.db, { campaignId: otherCampaignId });
    const otherTurn = storage.turns.start({ sessionId: otherSessionId, policyVersionId: 1 });
    const otherSession: SessionContext = {
      campaignId: otherCampaignId,
      system: session.system,
      sessionId: otherSessionId,
      turn: { turnId: otherTurn.id, policyVersionId: 1 }
    };
    const recordsBefore = records();

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(otherSession, { entityId: wolf.id, reasonCode: 'fled' })
      )
    ).rejects.toThrow(`Encounter entity not found: ${wolf.id}`);

    expect(storage.characters.encounterEntities.get(wolf.id)).toMatchObject({ status: 'active' });
    expect(storage.characters.runtimeSubjectResources.listBySubject(subject)).toEqual([
      expect.objectContaining({ resourceId: 'hp', currentValue: 11 })
    ]);
    expect(records()).toEqual(recordsBefore);
    expect(combatantIds()).toEqual([wolf.id]);
    expect(storage.eventLog.listRecent(otherSessionId, 10)).toEqual([]);
  });
});
