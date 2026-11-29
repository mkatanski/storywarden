import { describe, expect, it } from 'vitest';
import { createCombatDefinitions } from '../testing/combat-systems';
import { givenHistory, historySessionId as session } from '../testing/combat-session-history';
import { ActiveRestNotFoundError } from './active-rest-not-found.error';
import { ActionSlotOpenedEvent } from './events/action-slot-opened.event';
import { CombatEndedEvent } from './events/combat-ended.event';
import { CombatStartedEvent } from './events/combat-started.event';
import { CombatTurnStartedEvent } from './events/combat-turn-started.event';
import { CombatantAddedEvent } from './events/combatant-added.event';
import { CombatantsDetachedEvent } from './events/combatants-detached.event';
import { RestCompletedEvent } from './events/rest-completed.event';
import { RestInterruptedEvent } from './events/rest-interrupted.event';
import { RestStartedEvent } from './events/rest-started.event';
import { RoundAdvancedEvent } from './events/round-advanced.event';
import { TimeAdvancedEvent } from './events/time-advanced.event';
import { TravelPaceSetEvent } from './events/travel-pace-set.event';
import { StateOfAnotherSessionError } from './state-of-another-session.error';
import { UnknownCombatDefinitionError } from './unknown-combat-definition.error';

// Two travel paces, `steady` and `cautious`, and the rest kind `breather`, whose completion
// applies the `breather` recovery.
const definitions = createCombatDefinitions();

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const pc2 = { kind: 'character', id: 'pc_2' } as const;

describe('CombatSession time, travel and rest', () => {
  it("advances the session's elapsed time per unit", () => {
    const combat = givenHistory(new TimeAdvancedEvent(session, 'minute', 10));

    combat.advanceTime({ unit: 'minute', amount: 5 });

    expect(combat.getUncommittedEvents()).toStrictEqual([
      new TimeAdvancedEvent(session, 'minute', 5)
    ]);
    expect([...combat.elapsed]).toEqual([['minute', 15]]);
  });

  it('sets the travel pace, which ends the travel before it', () => {
    const combat = givenHistory(new TravelPaceSetEvent(session, 'travel_1', 'steady'));

    combat.setTravelPace('travel_2', { paceId: 'cautious' }, definitions, false);

    expect(combat.getUncommittedEvents()).toStrictEqual([
      new TravelPaceSetEvent(session, 'travel_2', 'cautious')
    ]);
    expect(combat.activeTravelStateId).toBe('travel_2');
    expect(combat.travels.map(({ id, status }) => [id, status])).toEqual([
      ['travel_1', 'ended'],
      ['travel_2', 'active']
    ]);
  });

  it('keeps the travel active when its own pace changes, and refuses an unknown pace', () => {
    const combat = givenHistory(new TravelPaceSetEvent(session, 'travel_1', 'steady'));

    combat.setTravelPace('travel_1', { paceId: 'cautious' }, definitions, false);

    expect(combat.travels).toEqual([
      {
        id: 'travel_1',
        paceId: 'cautious',
        status: 'active',
        lastChange: { travelStateId: 'travel_1', paceId: 'cautious' }
      }
    ]);
    expect(() => {
      combat.setTravelPace('travel_2', { paceId: 'dash' }, definitions, true);
    }).toThrow(UnknownCombatDefinitionError.travelPace('dash'));
  });

  it('starts a rest, which interrupts the rest in progress, with its subjects as characters', () => {
    const combat = givenHistory(new RestStartedEvent(session, 'rest_1', 'breather', [pc1]));

    combat.startRest(
      'rest_2',
      { restKindId: 'breather', subjects: [pc1, pc2] },
      definitions,
      false
    );

    expect(combat.getUncommittedEvents()).toStrictEqual([
      new RestStartedEvent(session, 'rest_2', 'breather', [pc1, pc2])
    ]);
    expect(combat.rests.map(({ id, status }) => [id, status])).toEqual([
      ['rest_1', 'interrupted'],
      ['rest_2', 'in_progress']
    ]);
    expect(() => {
      combat.startRest('rest_3', { restKindId: 'camp', subjects: [pc1] }, definitions, true);
    }).toThrow(UnknownCombatDefinitionError.restKind('camp'));
  });

  it("refuses the id of another session's travel or rest, after its definition checks", () => {
    const combat = givenHistory();

    expect(() => {
      combat.setTravelPace('travel_9', { paceId: 'steady' }, definitions, true);
    }).toThrow(StateOfAnotherSessionError.travel('travel_9'));
    expect(() => {
      combat.startRest('rest_9', { restKindId: 'breather', subjects: [pc1] }, definitions, true);
    }).toThrow('Rest state belongs to another session: rest_9');
    expect(combat.getUncommittedEvents()).toEqual([]);
  });

  it("completes the rest in progress, once per resting character, with its kind's recoveries", () => {
    const combat = givenHistory(
      new RestStartedEvent(session, 'rest_1', 'breather', [pc1, pc2, pc1])
    );

    combat.completeRest(
      { restStateId: 'rest_1', elapsed: { unit: 'hour', amount: 1 }, interrupted: true },
      definitions
    );

    expect(combat.getUncommittedEvents()).toStrictEqual([
      new RestCompletedEvent(session, {
        restStateId: 'rest_1',
        restKindId: 'breather',
        elapsedUnit: 'hour',
        elapsedAmount: 1,
        interrupted: true,
        subjects: [pc1, pc2],
        completionRecoveries: ['breather']
      })
    ]);
    expect(combat.activeRestStateId).toBeNull();
    expect(combat.rests[0]?.status).toBe('completed');
  });

  it('refuses to complete a rest that is not in progress, or whose kind the module dropped', () => {
    const combat = givenHistory(
      new RestStartedEvent(session, 'rest_1', 'breather', [pc1]),
      new RestInterruptedEvent(session, 'rest_1', 'breather'),
      new RestStartedEvent(session, 'rest_2', 'camp', [pc1])
    );

    expect(() => {
      combat.completeRest(
        { restStateId: 'rest_1', elapsed: { unit: 'hour', amount: 1 }, interrupted: false },
        definitions
      );
    }).toThrow(new ActiveRestNotFoundError('rest_1'));
    expect(() => {
      combat.completeRest(
        { restStateId: 'rest_2', elapsed: { unit: 'hour', amount: 1 }, interrupted: false },
        definitions
      );
    }).toThrow(UnknownCombatDefinitionError.restKind('camp'));
    expect(combat.getUncommittedEvents()).toEqual([]);
  });

  it('interrupts the rest in progress, and refuses one that is not', () => {
    const combat = givenHistory(new RestStartedEvent(session, 'rest_1', 'breather', [pc1]));

    expect(() => {
      combat.interruptRest({ restStateId: 'rest_2' });
    }).toThrow('Active rest not found: rest_2');

    combat.interruptRest({ restStateId: 'rest_1' });

    expect(combat.getUncommittedEvents()).toStrictEqual([
      new RestInterruptedEvent(session, 'rest_1', 'breather')
    ]);
    expect(combat.rests[0]?.lastChange).toEqual({ restStateId: 'rest_1', restKindId: 'breather' });
  });
});

describe('CombatSession replay', () => {
  const nim = { combatantId: 'pc_1', displayName: 'Nim', subject: pc1 } as const;
  const wolf = {
    combatantId: 'wolf_1',
    displayName: 'Wolf',
    subject: { kind: 'encounter_entity', id: 'wolf_1' }
  } as const;

  it('takes the position of the last replayed event as its version, and records nothing', () => {
    const combat = givenHistory(
      new TimeAdvancedEvent(session, 'minute', 1),
      new TimeAdvancedEvent(session, 'minute', 2)
    );

    expect(combat.version).toBe(2);
    expect(combat.getUncommittedEvents()).toEqual([]);
    expect(givenHistory().version).toBe(0);
  });

  it("clears the session's active encounter when any encounter ends, as the projection did", () => {
    const combat = givenHistory(
      new CombatStartedEvent(session, 'enc_1'),
      new CombatStartedEvent(session, 'enc_2'),
      new CombatEndedEvent(session, 'enc_1')
    );

    expect(combat.activeEncounterId).toBeNull();
    expect(combat.encounter('enc_2')?.isActive).toBe(true);
  });

  it('restarts an encounter started twice, keeping its roster and counters', () => {
    const combat = givenHistory(
      new CombatStartedEvent(session, 'enc_1'),
      new CombatantAddedEvent(session, 'enc_1', nim),
      new RoundAdvancedEvent(session, 'enc_1', 'round', 2),
      new CombatTurnStartedEvent(session, 'enc_1', 'pc_1', 4),
      new CombatEndedEvent(session, 'enc_1'),
      new CombatStartedEvent(session, 'enc_1')
    );
    const encounter = combat.encounter('enc_1');

    expect(encounter?.isActive).toBe(true);
    expect(encounter?.activeCombatantId).toBeNull();
    expect(encounter?.activeTurnNumber).toBe(0);
    expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1']);
    expect(encounter?.counters.get('round')).toBe(2);
  });

  it('leaves out records of an encounter this stream never started', () => {
    const combat = givenHistory(
      new CombatantAddedEvent(session, 'enc_other', nim),
      new RoundAdvancedEvent(session, 'enc_other', 'round', 1),
      new CombatEndedEvent(session, 'enc_other')
    );

    expect(combat.encounters).toEqual([]);
  });

  it('drops detached combatants without a trace, and the active one leaves its turn number', () => {
    const combat = givenHistory(
      new CombatStartedEvent(session, 'enc_1'),
      new CombatantAddedEvent(session, 'enc_1', nim),
      new CombatantAddedEvent(session, 'enc_1', wolf),
      new CombatTurnStartedEvent(session, 'enc_1', 'wolf_1', 2),
      new ActionSlotOpenedEvent(session, 'enc_1', 'wolf_1', 'main'),
      new CombatantsDetachedEvent(session, 'enc_1', ['wolf_1'], true)
    );
    const encounter = combat.encounter('enc_1');

    expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1']);
    expect(encounter?.activeCombatantId).toBeNull();
    expect(encounter?.activeTurnNumber).toBe(2);

    combat.addCombatant({ ...wolf, encounterId: 'enc_1' });

    expect(combat.encounter('enc_1')?.combatant('wolf_1')?.actionSlots.size).toBe(0);
  });

  it('keeps the active place empty when the detached active combatant joins again', () => {
    const combat = givenHistory(
      new CombatStartedEvent(session, 'enc_1'),
      new CombatantAddedEvent(session, 'enc_1', nim),
      new CombatantAddedEvent(session, 'enc_1', wolf),
      new CombatTurnStartedEvent(session, 'enc_1', 'wolf_1', 2),
      new CombatantsDetachedEvent(session, 'enc_1', ['wolf_1'], true),
      new CombatantAddedEvent(session, 'enc_1', wolf)
    );
    const encounter = combat.encounter('enc_1');

    expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1', 'wolf_1']);
    expect(encounter?.activeCombatantId).toBeNull();
    expect(encounter?.activeTurnNumber).toBe(2);
  });
});
