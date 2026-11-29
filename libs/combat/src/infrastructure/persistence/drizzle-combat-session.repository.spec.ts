import type { IEvent } from '@nestjs/cqrs';
import { describe, expect, it } from 'vitest';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  seedSession,
  transactionRunnerOn
} from '@storywarden/core/testing';
import { readCombatSnapshot } from '../../application/queries/read-combat-snapshot';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';
import { ActionSlotOpenedEvent } from '../../domain/events/action-slot-opened.event';
import { CombatStartedEvent } from '../../domain/events/combat-started.event';
import { CombatTurnStartedEvent } from '../../domain/events/combat-turn-started.event';
import { CombatantAddedEvent } from '../../domain/events/combatant-added.event';
import { CombatantRemovedEvent } from '../../domain/events/combatant-removed.event';
import { InitiativeOrderSetEvent } from '../../domain/events/initiative-order-set.event';
import { RestStartedEvent } from '../../domain/events/rest-started.event';
import { RoundAdvancedEvent } from '../../domain/events/round-advanced.event';
import { TimeAdvancedEvent } from '../../domain/events/time-advanced.event';
import { TravelPaceSetEvent } from '../../domain/events/travel-pace-set.event';
import { StaleCombatSessionError } from '../../domain/stale-combat-session.error';
import { createCombatDefinitions } from '../../testing/combat-systems';
import { DrizzleCombatSessionRepository } from './drizzle-combat-session.repository';
import { DrizzleCombatStateRepository } from './drizzle-combat-state.repository';
import { DrizzleProgressionRepository } from './drizzle-progression.repository';

const combatDefinitions: CombatDefinitionsDocument = createCombatDefinitions();

/** A migrated in-memory database with one session in a turn, and the session repository on it. */
function openSessions(title: string) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const combatState = new DrizzleCombatStateRepository(drizzle);
  const progression = new DrizzleProgressionRepository(drizzle);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const sessionId = seedSession(db, { campaignId, title });
  const turn = new DrizzleTurnRepository(drizzle).start({ sessionId, policyVersionId: 1 });
  const sessions = new DrizzleCombatSessionRepository(
    progression,
    combatState,
    transactionRunnerOn(db)
  );
  const origin = { turnId: turn.id, policyVersionId: 1 };

  return {
    db,
    combatState,
    progression,
    sessions,
    sessionId,
    origin,
    /** Loads the session, applies `events` to it as new ones, and saves them. */
    save: (events: IEvent[]) => {
      const session = sessions.load(sessionId);

      for (const event of events) {
        session.apply(event);
      }

      return sessions.save(session, origin);
    }
  };
}

const nim = {
  combatantId: 'pc_1',
  displayName: 'Nim',
  subject: { kind: 'character', id: 'pc_1' }
} as const;

describe('DrizzleCombatSessionRepository', () => {
  it('saves combat, elapsed, counter, travel, and rest events into the projected state', () => {
    const { save, combatState, progression, sessionId } = openSessions('Session 1');

    const committed = save([
      new CombatStartedEvent(sessionId, 'enc_1'),
      new CombatantAddedEvent(sessionId, 'enc_1', { ...nim, sideKey: 'party' }),
      new InitiativeOrderSetEvent(sessionId, 'enc_1', [
        { combatantId: 'pc_1', rank: 1, score: 14 }
      ]),
      new RoundAdvancedEvent(sessionId, 'enc_1', 'round', 1),
      new CombatTurnStartedEvent(sessionId, 'enc_1', 'pc_1', 1),
      new ActionSlotOpenedEvent(sessionId, 'enc_1', 'pc_1', 'main'),
      new TimeAdvancedEvent(sessionId, 'minute', 10),
      new TravelPaceSetEvent(sessionId, 'travel_1', 'cautious'),
      new RestStartedEvent(sessionId, 'rest_1', 'breather', [{ kind: 'character', id: 'pc_1' }])
    ]);

    expect(committed).toEqual(progression.listBySession(sessionId));
    expect(
      committed.map(({ sequence, kind, scopeType, scopeId }) => [
        sequence,
        kind,
        scopeType,
        scopeId
      ])
    ).toEqual([
      [1, 'combat_started', 'encounter', 'enc_1'],
      [2, 'combatant_added', 'encounter', 'enc_1'],
      [3, 'initiative_order_set', 'encounter', 'enc_1'],
      [4, 'round_advanced', 'encounter', 'enc_1'],
      [5, 'turn_started', 'encounter', 'enc_1'],
      [6, 'action_slot_opened', 'combatant', 'pc_1'],
      [7, 'time_advanced', 'session', sessionId],
      [8, 'travel_pace_set', 'session', sessionId],
      [9, 'rest_started', 'session', sessionId]
    ]);
    expect(combatState.getSession(sessionId)).toMatchObject({ lastProgressionSequence: 9 });
    expect(readCombatSnapshot(combatState, combatDefinitions, sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeCombatantId: 'pc_1',
        activeTurnNumber: 1,
        primaryCounter: {
          counterKey: 'round',
          value: 1
        },
        combatants: [
          expect.objectContaining({
            combatantId: 'pc_1',
            displayName: 'Nim',
            subject: {
              kind: 'character',
              id: 'pc_1'
            },
            initiativeRank: 1,
            initiativeScore: 14
          })
        ],
        activeCombatantSlots: [
          {
            slotKey: 'main',
            state: 'open'
          }
        ]
      },
      activeTravel: {
        paceId: 'cautious'
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      },
      elapsed: [
        {
          scopeType: 'session',
          scopeId: sessionId,
          unit: 'minute',
          totalAmount: 10
        }
      ],
      counters: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          counterKey: 'round',
          value: 1
        }
      ]
    });
  });

  it('surfaces the module-defined primary encounter counter instead of assuming round', () => {
    const { save, combatState, sessionId } = openSessions('Session 2');
    const definitions: CombatDefinitionsDocument = {
      ...combatDefinitions,
      counters: [{ id: 'exchange' }]
    };

    save([
      new CombatStartedEvent(sessionId, 'enc_exchange'),
      new CombatantAddedEvent(sessionId, 'enc_exchange', nim),
      new RoundAdvancedEvent(sessionId, 'enc_exchange', 'exchange', 1)
    ]);

    expect(readCombatSnapshot(combatState, definitions, sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_exchange',
        primaryCounter: {
          counterKey: 'exchange',
          value: 1
        }
      }
    });
  });

  it('preserves encounter-entity combatant subjects in state and snapshots', () => {
    const { save, combatState, sessionId } = openSessions('Session Subject Seam');

    save([
      new CombatStartedEvent(sessionId, 'enc_subject'),
      new CombatantAddedEvent(sessionId, 'enc_subject', {
        combatantId: 'npc_1',
        displayName: 'Bandit',
        sideKey: 'foes',
        subject: { kind: 'encounter_entity', id: 'npc_1' }
      })
    ]);

    expect(combatState.listEncounterCombatants('enc_subject')).toEqual([
      expect.objectContaining({
        combatantId: 'npc_1',
        subject: {
          kind: 'encounter_entity',
          id: 'npc_1'
        }
      })
    ]);
    expect(combatState.listEncounterCombatants('enc_subject')[0]).not.toHaveProperty('characterId');
    expect(readCombatSnapshot(combatState, combatDefinitions, sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_subject',
        combatants: [
          expect.objectContaining({
            combatantId: 'npc_1',
            subject: {
              kind: 'encounter_entity',
              id: 'npc_1'
            }
          })
        ]
      }
    });
  });

  it('closes prior travel and rest rows when newer ones become active', () => {
    const { save, db, combatState, sessionId } = openSessions('Session 4');
    const definitions: CombatDefinitionsDocument = {
      ...combatDefinitions,
      restKinds: [
        { id: 'breather', completionRecoveries: ['breather'] },
        { id: 'camp', completionRecoveries: [] }
      ]
    };
    const restingNim = [{ kind: 'character', id: 'pc_1' }] as const;

    save([
      new TravelPaceSetEvent(sessionId, 'travel_1', 'steady'),
      new TravelPaceSetEvent(sessionId, 'travel_2', 'cautious'),
      new RestStartedEvent(sessionId, 'rest_1', 'breather', restingNim),
      new RestStartedEvent(sessionId, 'rest_2', 'camp', restingNim)
    ]);

    expect(
      db
        .prepare(
          `SELECT status
         FROM travel_states
         WHERE travel_state_id = ?`
        )
        .get('travel_1') as { status: string } | undefined
    ).toEqual({ status: 'ended' });
    expect(
      db
        .prepare(
          `SELECT status
         FROM rest_states
         WHERE rest_state_id = ?`
        )
        .get('rest_1') as { status: string } | undefined
    ).toEqual({ status: 'interrupted' });
    expect(readCombatSnapshot(combatState, definitions, sessionId)).toMatchObject({
      activeTravel: {
        paceId: 'cautious'
      },
      activeRest: {
        restKindId: 'camp',
        status: 'in_progress'
      }
    });
  });

  it('clears active combatant state when the active combatant is removed', () => {
    const { save, combatState, sessionId } = openSessions('Session 5');

    save([
      new CombatStartedEvent(sessionId, 'enc_1'),
      new CombatantAddedEvent(sessionId, 'enc_1', nim),
      new RoundAdvancedEvent(sessionId, 'enc_1', 'round', 1),
      new CombatTurnStartedEvent(sessionId, 'enc_1', 'pc_1', 1),
      new ActionSlotOpenedEvent(sessionId, 'enc_1', 'pc_1', 'main'),
      new CombatantRemovedEvent(sessionId, 'enc_1', 'pc_1')
    ]);

    expect(readCombatSnapshot(combatState, combatDefinitions, sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeCombatantId: null,
        activeCombatantSlots: [],
        combatants: [
          expect.objectContaining({
            combatantId: 'pc_1',
            participationStatus: 'removed'
          })
        ]
      }
    });
  });

  it('loads a session by replaying its records, at the version of its last one', () => {
    const { save, sessions, sessionId } = openSessions('Session 6');

    save([
      new CombatStartedEvent(sessionId, 'enc_1'),
      new CombatantAddedEvent(sessionId, 'enc_1', nim),
      new CombatTurnStartedEvent(sessionId, 'enc_1', 'pc_1', 1),
      new ActionSlotOpenedEvent(sessionId, 'enc_1', 'pc_1', 'main')
    ]);
    save([new TimeAdvancedEvent(sessionId, 'minute', 10)]);

    const session = sessions.load(sessionId);

    expect(session.version).toBe(5);
    expect(session.getUncommittedEvents()).toEqual([]);
    expect(session.activeEncounterId).toBe('enc_1');
    expect(session.encounter('enc_1')?.activeCombatantId).toBe('pc_1');
    expect([...(session.encounter('enc_1')?.combatant('pc_1')?.actionSlots ?? [])]).toEqual([
      ['main', 'open']
    ]);
    expect([...session.elapsed]).toEqual([['minute', 10]]);
  });

  it('loads a session from its records alone, whatever the projected state holds', () => {
    const { save, db, sessions, sessionId } = openSessions('Session 7');

    save([
      new CombatStartedEvent(sessionId, 'enc_1'),
      new CombatantAddedEvent(sessionId, 'enc_1', nim),
      new CombatTurnStartedEvent(sessionId, 'enc_1', 'pc_1', 1)
    ]);
    db.prepare('UPDATE encounter_states SET active_combatant_id = NULL').run();
    db.prepare('DELETE FROM encounter_combatant_states').run();

    const encounter = sessions.load(sessionId).encounter('enc_1');

    expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1']);
    expect(encounter?.activeCombatantId).toBe('pc_1');
  });

  it('saves a detachment as a record that replays at its place, and takes the rows out', () => {
    const { save, combatState, progression, sessions, sessionId, origin } =
      openSessions('Session 8');
    const wolf = {
      combatantId: 'wolf_1',
      displayName: 'Wolf',
      subject: { kind: 'encounter_entity', id: 'wolf_1' }
    } as const;

    save([
      new CombatStartedEvent(sessionId, 'enc_1'),
      new CombatantAddedEvent(sessionId, 'enc_1', nim),
      new CombatantAddedEvent(sessionId, 'enc_1', wolf),
      new CombatTurnStartedEvent(sessionId, 'enc_1', 'wolf_1', 3),
      new ActionSlotOpenedEvent(sessionId, 'enc_1', 'wolf_1', 'main')
    ]);

    const combat = sessions.load(sessionId);

    combat.detachSubjectCombatants('enc_1', wolf.subject);
    expect(sessions.save(combat, origin)).toEqual([
      expect.objectContaining({
        sequence: 6,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatants_detached',
        payload: { combatantIds: ['wolf_1'], activeCombatantCleared: true }
      })
    ]);
    expect(combatState.listEncounterCombatants('enc_1').map((row) => row.combatantId)).toEqual([
      'pc_1'
    ]);
    expect(combatState.listCombatantSlots('enc_1', 'wolf_1')).toEqual([]);
    expect(combatState.getEncounter('enc_1')).toMatchObject({
      activeCombatantId: null,
      activeTurnNumber: 3
    });

    const encounter = sessions.load(sessionId).encounter('enc_1');

    expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1']);
    expect(encounter?.activeCombatantId).toBeNull();
    expect(encounter?.activeTurnNumber).toBe(3);

    save([new CombatantAddedEvent(sessionId, 'enc_1', wolf)]);

    const rejoined = sessions.load(sessionId).encounter('enc_1');

    // The wolf is back in the roster, but not in the active place the detachment emptied.
    expect(rejoined?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1', 'wolf_1']);
    expect(rejoined?.activeCombatantId).toBeNull();
    expect(combatState.getEncounter('enc_1')?.activeCombatantId).toBeNull();
    expect(progression.listBySession(sessionId).map((record) => record.kind)).toContain(
      'combatants_detached'
    );
  });

  it('refuses to save a session that another save overtook, and stores nothing of it', () => {
    const { save, combatState, progression, sessions, sessionId, origin } =
      openSessions('Session 9');

    save([new TimeAdvancedEvent(sessionId, 'minute', 10)]);

    const first = sessions.load(sessionId);
    const second = sessions.load(sessionId);

    first.advanceTime({ unit: 'minute', amount: 5 });
    sessions.save(first, origin);
    second.advanceTime({ unit: 'hour', amount: 1 });

    expect(() => sessions.save(second, origin)).toThrow(
      new StaleCombatSessionError(sessionId, 1, 2)
    );
    expect(progression.listBySession(sessionId).map((record) => record.sequence)).toEqual([1, 2]);
    expect(combatState.listElapsedBySession(sessionId)).toEqual([
      { scopeType: 'session', scopeId: sessionId, unit: 'minute', totalAmount: 15 }
    ]);
    expect(combatState.getSession(sessionId)).toMatchObject({ lastProgressionSequence: 2 });
  });
});
