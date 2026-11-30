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
  const turn = new DrizzleTurnRepository(drizzle).start({ sessionId, policyVersionId: 1 });
  const state = new DrizzleCombatStateRepository(drizzle);
  const progression = new DrizzleProgressionRepository(drizzle);
  const sessions = new DrizzleCombatSessionRepository(progression, state, transactionRunnerOn(db));
  const origin = { turnId: turn.id, policyVersionId: 1 };
  const outsideTurn: SessionContext = { campaignId, system: combatPin, sessionId };
  const session: SessionContext = { ...outsideTurn, turn: origin };
  const combat = sessions.load(sessionId);

  for (const event of [
    new CombatStartedEvent(sessionId, 'enc_1'),
    new CombatantAddedEvent(sessionId, 'enc_1', profile('hero', hero)),
    new CombatantAddedEvent(sessionId, 'enc_1', profile('wolf', wolf)),
    new CombatTurnStartedEvent(sessionId, 'enc_1', active, 2),
    new ActionSlotOpenedEvent(sessionId, 'enc_1', active, 'main')
  ]) {
    combat.apply(event);
  }

  sessions.save(combat, origin);

  const remover = new CombatantRemover(sessions);
  const remove = (
    call: SessionContext,
    encounterId: string,
    subject: RuntimeSubjectRef,
    turnOfRemoval: TurnMetadata | undefined = call.turn
  ): string[] =>
    runInTransaction(db, () =>
      remover.removeSubjectCombatants(call, turnOfRemoval, encounterId, subject)
    );

  return {
    state,
    progression,
    sessions,
    session,
    outsideTurn,
    origin,
    sessionId,
    turnId: turn.id,
    remove
  };
}

describe('CombatantRemover', () => {
  it("records the subject's combatants as detached, and takes them out of the projected state", () => {
    const { state, progression, sessions, session, sessionId, turnId, remove } =
      createEncounter('hero');

    expect(remove(session, 'enc_1', wolf)).toEqual(['wolf']);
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

  it('empties the active place the detached combatant held, and keeps the turn number', () => {
    const { state, progression, sessionId, session, remove } = createEncounter('wolf');

    expect(remove(session, 'enc_1', wolf)).toEqual(['wolf']);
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

  it('records nothing for a subject without combatants, an unknown encounter, or another session', () => {
    const { state, progression, sessionId, session, remove } = createEncounter('hero');

    expect(remove(session, 'enc_1', { kind: 'encounter_entity', id: 'bear' })).toEqual([]);
    expect(remove(session, 'enc_missing', wolf)).toEqual([]);
    expect(remove({ ...session, sessionId: 'session_other' }, 'enc_1', wolf)).toEqual([]);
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

    expect(remove(turnNotToRead, 'enc_1', wolf, origin)).toEqual(['wolf']);
    expect(progression.listBySession(sessionId).at(-1)).toMatchObject({
      kind: 'combatants_detached',
      originTurnId: origin.turnId,
      originPolicyVersionId: origin.policyVersionId
    });
  });

  it('refuses to detach combatants outside a turn, and writes nothing', () => {
    const { state, progression, sessionId, outsideTurn, remove } = createEncounter('hero');

    expect(() => remove(outsideTurn, 'enc_1', wolf)).toThrow(
      'Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.'
    );
    expect(remove(outsideTurn, 'enc_1', { kind: 'encounter_entity', id: 'bear' })).toEqual([]);
    expect(progression.listBySession(sessionId)).toHaveLength(5);
    expect(state.listEncounterCombatants('enc_1')).toHaveLength(2);
  });
});
