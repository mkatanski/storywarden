import type { IEvent } from '@nestjs/cqrs';
import { describe, it } from 'vitest';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { createDatabase, runInTransaction, runMigrations } from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  seedSession,
  transactionRunnerOn
} from '@storywarden/core/testing';
import type { RuntimeSubjectRef, SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { ActionSlotOpenedEvent } from '../domain/events/action-slot-opened.event';
import { CombatEndedEvent } from '../domain/events/combat-ended.event';
import { CombatStartedEvent } from '../domain/events/combat-started.event';
import { CombatTurnStartedEvent } from '../domain/events/combat-turn-started.event';
import { CombatantAddedEvent } from '../domain/events/combatant-added.event';
import { DrizzleCombatSessionRepository } from '../infrastructure/persistence/drizzle-combat-session.repository';
import { DrizzleCombatStateRepository } from '../infrastructure/persistence/drizzle-combat-state.repository';
import { DrizzleProgressionRepository } from '../infrastructure/persistence/drizzle-progression.repository';
import { combatPin } from '../testing/combat-systems';
import { CombatantRemover } from './combatant-remover';

const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;
const hero = { kind: 'character', id: 'pc_1' } as const;

function profile(combatantId: string, subject: RuntimeSubjectRef) {
  return { combatantId, displayName: combatantId, subject };
}

/**
 * A session in a turn whose encounter `enc_1` has the hero and the wolf as combatants, `active`
 * taking the turn with its `main` slot open, stored as progression records; `outsideTurn` is the
 * same session without the turn. `remove` runs the remover in a transaction, as characters'
 * removal of an encounter entity does, with the turn of the call unless it is given another.
 * `record` stores more of the session's combat in the turn of the setup, and `startTurn` starts a
 * later turn of the session.
 */
function createEncounter(active: 'hero' | 'wolf') {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion
  });
  const sessionId = seedSession(db, { campaignId, title: 'Session 1' });
  const turns = new DrizzleTurnRepository(drizzle);
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const state = new DrizzleCombatStateRepository(drizzle);
  const progression = new DrizzleProgressionRepository(drizzle);
  const sessions = new DrizzleCombatSessionRepository(progression, state, transactionRunnerOn(db));
  const origin = { turnId: turn.id, policyVersionId: 1 };
  const outsideTurn: SessionContext = { campaignId, system: combatPin, sessionId };
  const session: SessionContext = { ...outsideTurn, turn: origin };
  const record = (...events: IEvent[]) => {
    const combat = sessions.load(sessionId);

    for (const event of events) {
      combat.apply(event);
    }

    sessions.save(combat, origin);
  };

  record(
    new CombatStartedEvent(sessionId, 'enc_1'),
    new CombatantAddedEvent(sessionId, 'enc_1', profile('hero', hero)),
    new CombatantAddedEvent(sessionId, 'enc_1', profile('wolf', wolf)),
    new CombatTurnStartedEvent(sessionId, 'enc_1', active, 2),
    new ActionSlotOpenedEvent(sessionId, 'enc_1', active, 'main')
  );

  const remover = new CombatantRemover(sessions);
  const remove = (
    call: SessionContext,
    subject: RuntimeSubjectRef,
    turnOfRemoval: TurnMetadata | undefined = call.turn
  ): string[] =>
    runInTransaction(db, () => remover.removeSubjectCombatants(call, turnOfRemoval, subject));
  const startTurn = (): TurnMetadata => ({
    turnId: turns.start({ sessionId, policyVersionId: 1 }).id,
    policyVersionId: 1
  });

  return {
    state,
    progression,
    sessions,
    session,
    outsideTurn,
    origin,
    sessionId,
    turnId: turn.id,
    record,
    remove,
    startTurn
  };
}

describe('CombatantRemover', () => {
  it("records the subject's combatants as detached, and takes them out of the projected state", () => {
    const { state, progression, sessions, session, sessionId, turnId, remove } =
      createEncounter('hero');

    expect(remove(session, wolf)).toEqual(['wolf']);
    expect(progression.listBySession(sessionId).at(-1)).toMatchObject({
      sequence: 6,
      scopeType: 'encounter',
      scopeId: 'enc_1',
      kind: 'combatants_detached',
      payload: { combatantIds: ['wolf'], activeCombatantCleared: false },
      originTurnId: turnId
    });
    expect(state.listEncounterCombatants('enc_1').map((entry) => entry.combatantId)).toEqual([
      'hero'
    ]);
    expect(state.listCombatantSlots('enc_1', 'hero')).toEqual([{ slotKey: 'main', state: 'open' }]);
    expect(state.getEncounter('enc_1')).toMatchObject({
      activeCombatantId: 'hero',
      activeTurnNumber: 2
    });
    expect(state.getSession(sessionId)).toMatchObject({ lastProgressionSequence: 6 });
    expect(
      sessions
        .load(sessionId)
        .encounter('enc_1')
        ?.combatants.map((combatant) => combatant.id)
    ).toEqual(['hero']);
  });

  it('detaches the subject from every encounter of the session, with one record per encounter of the turn of the removal', () => {
    const { state, progression, sessions, session, sessionId, record, remove, startTurn } =
      createEncounter('hero');
    // The wolf fled `enc_1`, which ended, and fights again in `enc_2` under the same combatant
    // id, taking the turn there.
    record(
      new CombatEndedEvent(sessionId, 'enc_1'),
      new CombatStartedEvent(sessionId, 'enc_2'),
      new CombatantAddedEvent(sessionId, 'enc_2', profile('hero', hero)),
      new CombatantAddedEvent(sessionId, 'enc_2', profile('wolf', wolf)),
      new CombatTurnStartedEvent(sessionId, 'enc_2', 'wolf', 1),
      new ActionSlotOpenedEvent(sessionId, 'enc_2', 'wolf', 'main'),
      new ActionSlotOpenedEvent(sessionId, 'enc_2', 'hero', 'main')
    );
    const removalTurn = startTurn();
    const rosterOf = (encounterId: string) =>
      state.listEncounterCombatants(encounterId).map((entry) => entry.combatantId);

    expect(remove({ ...session, turn: removalTurn }, wolf)).toEqual(['wolf', 'wolf']);
    expect(progression.listBySession(sessionId).slice(-2)).toMatchObject([
      {
        sequence: 13,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatants_detached',
        payload: { combatantIds: ['wolf'], activeCombatantCleared: false },
        originTurnId: removalTurn.turnId
      },
      {
        sequence: 14,
        scopeType: 'encounter',
        scopeId: 'enc_2',
        kind: 'combatants_detached',
        payload: { combatantIds: ['wolf'], activeCombatantCleared: true },
        originTurnId: removalTurn.turnId
      }
    ]);
    expect(rosterOf('enc_1')).toEqual(['hero']);
    expect(rosterOf('enc_2')).toEqual(['hero']);
    expect(state.listCombatantSlots('enc_1', 'wolf')).toEqual([]);
    expect(state.listCombatantSlots('enc_2', 'wolf')).toEqual([]);
    expect(state.listCombatantSlots('enc_2', 'hero')).toEqual([{ slotKey: 'main', state: 'open' }]);
    expect(state.getEncounter('enc_1')).toMatchObject({ status: 'ended' });
    expect(state.getEncounter('enc_2')).toMatchObject({
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 1
    });
    expect(state.getSession(sessionId)).toMatchObject({ lastProgressionSequence: 14 });
    expect(
      sessions
        .load(sessionId)
        .encounters.map((encounter) => encounter.combatants.map((combatant) => combatant.id))
    ).toEqual([['hero'], ['hero']]);
  });

  it('empties the active place the detached combatant held, and keeps the turn number', () => {
    const { state, progression, sessionId, session, remove } = createEncounter('wolf');

    expect(remove(session, wolf)).toEqual(['wolf']);
    expect(progression.listBySession(sessionId).at(-1)?.payload).toEqual({
      combatantIds: ['wolf'],
      activeCombatantCleared: true
    });
    expect(state.listCombatantSlots('enc_1', 'wolf')).toEqual([]);
    expect(state.getEncounter('enc_1')).toMatchObject({
      activeCombatantId: null,
      activeTurnNumber: 2
    });
  });

  it('records nothing for a subject without combatants, or in another session', () => {
    const { state, progression, sessionId, session, remove } = createEncounter('hero');

    expect(remove(session, { kind: 'encounter_entity', id: 'bear' })).toEqual([]);
    expect(remove({ ...session, sessionId: 'session_other' }, wolf)).toEqual([]);
    expect(progression.listBySession(sessionId)).toHaveLength(5);
    expect(state.listEncounterCombatants('enc_1')).toHaveLength(2);
  });

  it('records the turn it is given, and never reads the turn of the session', () => {
    const { progression, outsideTurn, origin, sessionId, remove } = createEncounter('hero');
    const turnNotToRead: SessionContext = {
      ...outsideTurn,
      get turn(): TurnMetadata | undefined {
        throw new Error('The remover read session.turn');
      }
    };

    expect(remove(turnNotToRead, wolf, origin)).toEqual(['wolf']);
    expect(progression.listBySession(sessionId).at(-1)).toMatchObject({
      kind: 'combatants_detached',
      originTurnId: origin.turnId,
      originPolicyVersionId: origin.policyVersionId
    });
  });

  it('refuses to detach combatants outside a turn, and writes nothing', () => {
    const { state, progression, sessionId, outsideTurn, remove } = createEncounter('hero');

    expect(() => remove(outsideTurn, wolf)).toThrow(
      'Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.'
    );
    expect(remove(outsideTurn, { kind: 'encounter_entity', id: 'bear' })).toEqual([]);
    expect(progression.listBySession(sessionId)).toHaveLength(5);
    expect(state.listEncounterCombatants('enc_1')).toHaveLength(2);
  });
});
