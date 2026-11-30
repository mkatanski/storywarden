import { describe, expect, it } from 'vitest';
import { createCombatDefinitions } from '../testing/combat-systems';
import { givenHistory, historySessionId as session } from '../testing/combat-session-history';
import { ActionSlotNotOpenError } from './action-slot-not-open.error';
import { ActiveEncounterNotFoundError } from './active-encounter-not-found.error';
import type { StartCombatRequest } from './combat.types';
import { DuplicateCombatantError } from './duplicate-combatant.error';
import { EncounterAlreadyExistsError } from './encounter-already-exists.error';
import { EncounterCombatantNotFoundError } from './encounter-combatant-not-found.error';
import { ActionSlotConsumedEvent } from './events/action-slot-consumed.event';
import { ActionSlotOpenedEvent } from './events/action-slot-opened.event';
import { CombatEndedEvent } from './events/combat-ended.event';
import { CombatStartedEvent } from './events/combat-started.event';
import { CombatTurnEndedEvent } from './events/combat-turn-ended.event';
import { CombatTurnStartedEvent } from './events/combat-turn-started.event';
import { CombatantAddedEvent } from './events/combatant-added.event';
import { CombatantRemovedEvent } from './events/combatant-removed.event';
import { CombatantsDetachedEvent } from './events/combatants-detached.event';
import { InitiativeOrderSetEvent } from './events/initiative-order-set.event';
import { RoundAdvancedEvent } from './events/round-advanced.event';
import { UnknownCombatDefinitionError } from './unknown-combat-definition.error';

// Manual initiative, a `round` counter, a `main` slot that opens each turn and a `response` slot
// that opens each round.
const definitions = createCombatDefinitions();

const nim = {
  combatantId: 'pc_1',
  displayName: 'Nim',
  subject: { kind: 'character', id: 'pc_1' },
  sideKey: 'party'
} as const;
const bandit = {
  combatantId: 'npc_1',
  displayName: 'Bandit',
  subject: { kind: 'encounter_entity', id: 'npc_1' }
} as const;

const startRequest: StartCombatRequest = {
  counterKey: 'round',
  combatants: [nim, bandit],
  initiativeOrder: [
    { combatantId: 'pc_1', rank: 1, score: 15 },
    { combatantId: 'npc_1', rank: 2 }
  ],
  activeCombatantId: 'pc_1'
};

/** The events of `startRequest` as the encounter `enc_1`: Nim's turn, with both slots open. */
const started = [
  new CombatStartedEvent(session, 'enc_1'),
  new CombatantAddedEvent(session, 'enc_1', nim),
  new CombatantAddedEvent(session, 'enc_1', bandit),
  new InitiativeOrderSetEvent(session, 'enc_1', startRequest.initiativeOrder),
  new RoundAdvancedEvent(session, 'enc_1', 'round', 1),
  new CombatTurnStartedEvent(session, 'enc_1', 'pc_1', 1),
  new ActionSlotOpenedEvent(session, 'enc_1', 'pc_1', 'main'),
  new ActionSlotOpenedEvent(session, 'enc_1', 'pc_1', 'response')
];

describe('CombatSession encounters', () => {
  describe('startCombat', () => {
    it('starts the encounter with its roster, order, first round and first turn', () => {
      const combat = givenHistory();

      combat.startCombat('enc_1', startRequest, definitions, false);

      expect(combat.getUncommittedEvents()).toStrictEqual(started);
      expect(combat.activeEncounterId).toBe('enc_1');
      expect(combat.encounter('enc_1')?.activeCombatantId).toBe('pc_1');
    });

    it('records only the roster fields of each combatant, and opens every slot of a trigger', () => {
      const combat = givenHistory();

      combat.startCombat(
        'enc_1',
        {
          ...startRequest,
          combatants: [{ ...bandit, sideKey: undefined }],
          initiativeOrder: [{ combatantId: 'npc_1', rank: 1 }],
          activeCombatantId: 'npc_1'
        },
        createCombatDefinitions({
          actionSlots: [{ id: 'bonus', refreshOn: ['turn_started', 'round_advanced'] }]
        }),
        false
      );

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatStartedEvent(session, 'enc_1'),
        new CombatantAddedEvent(session, 'enc_1', bandit),
        new InitiativeOrderSetEvent(session, 'enc_1', [{ combatantId: 'npc_1', rank: 1 }]),
        new RoundAdvancedEvent(session, 'enc_1', 'round', 1),
        new CombatTurnStartedEvent(session, 'enc_1', 'npc_1', 1),
        new ActionSlotOpenedEvent(session, 'enc_1', 'npc_1', 'bonus'),
        new ActionSlotOpenedEvent(session, 'enc_1', 'npc_1', 'bonus')
      ]);
    });

    it.each<[string, StartCombatRequest, Error]>([
      [
        'an unknown counter before any roster rule',
        { ...startRequest, counterKey: 'exchange', combatants: [nim, nim] },
        UnknownCombatDefinitionError.counter('exchange')
      ],
      [
        'a roster that names a combatant twice',
        { ...startRequest, combatants: [nim, { ...bandit, combatantId: 'pc_1' }] },
        DuplicateCombatantError.inStartingRoster('pc_1')
      ],
      [
        'an active combatant outside the roster',
        { ...startRequest, activeCombatantId: 'ghost' },
        new EncounterCombatantNotFoundError('ghost')
      ],
      [
        'an order that ranks a combatant outside the roster',
        { ...startRequest, initiativeOrder: [{ combatantId: 'ghost', rank: 1 }] },
        new EncounterCombatantNotFoundError('ghost')
      ]
    ])('refuses %s, and records nothing', (_case, request, error) => {
      const combat = givenHistory();

      expect(() => {
        combat.startCombat('enc_1', request, definitions, true);
      }).toThrow(error);
      expect(combat.getUncommittedEvents()).toEqual([]);
    });

    it('refuses an id that an encounter of this session or of another one has, active or ended', () => {
      const ended = givenHistory(...started, new CombatEndedEvent(session, 'enc_1'));

      expect(() => {
        ended.startCombat('enc_1', startRequest, definitions, false);
      }).toThrow(new EncounterAlreadyExistsError('enc_1'));
      expect(() => {
        givenHistory().startCombat('enc_9', startRequest, definitions, true);
      }).toThrow('Encounter already exists: enc_9');
      expect(ended.getUncommittedEvents()).toEqual([]);
    });
  });

  describe('endCombat', () => {
    it('ends an active encounter and clears the active one', () => {
      const combat = givenHistory(...started);

      combat.endCombat('enc_1');

      expect(combat.getUncommittedEvents()).toStrictEqual([new CombatEndedEvent(session, 'enc_1')]);
      expect(combat.encounter('enc_1')?.status).toBe('ended');
      expect(combat.activeEncounterId).toBeNull();
    });

    it('refuses an ended encounter and one the session never started', () => {
      const combat = givenHistory(...started, new CombatEndedEvent(session, 'enc_1'));

      expect(() => {
        combat.endCombat('enc_1');
      }).toThrow(new ActiveEncounterNotFoundError('enc_1'));
      expect(() => {
        combat.endCombat('enc_2');
      }).toThrow('Active encounter not found: enc_2');
    });
  });

  describe('addCombatant', () => {
    it('adds the combatant with its roster fields only', () => {
      const combat = givenHistory(...started);

      combat.addCombatant({
        encounterId: 'enc_1',
        combatantId: 'npc_2',
        displayName: 'Archer',
        subject: { kind: 'encounter_entity', id: 'npc_2' },
        sideKey: 'foes'
      });

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatantAddedEvent(session, 'enc_1', {
          combatantId: 'npc_2',
          displayName: 'Archer',
          subject: { kind: 'encounter_entity', id: 'npc_2' },
          sideKey: 'foes'
        })
      ]);
    });

    it('refuses the id of a removed combatant', () => {
      const combat = givenHistory(...started, new CombatantRemovedEvent(session, 'enc_1', 'npc_1'));

      expect(() => {
        combat.addCombatant({ ...bandit, encounterId: 'enc_1' });
      }).toThrow(DuplicateCombatantError.inEncounter('enc_1', 'npc_1'));
      expect(combat.getUncommittedEvents()).toEqual([]);
    });
  });

  describe('removeCombatant', () => {
    it('removes an active combatant, which takes the turn and its slots with it', () => {
      const combat = givenHistory(...started);

      combat.removeCombatant({ encounterId: 'enc_1', combatantId: 'pc_1' });

      const encounter = combat.encounter('enc_1');
      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatantRemovedEvent(session, 'enc_1', 'pc_1')
      ]);
      expect(encounter?.activeCombatantId).toBeNull();
      expect(encounter?.activeTurnNumber).toBe(0);
      expect(encounter?.combatant('pc_1')?.participationStatus).toBe('removed');
      expect(encounter?.combatant('pc_1')?.actionSlots.size).toBe(0);
    });

    it('refuses a combatant that was already removed', () => {
      const combat = givenHistory(...started, new CombatantRemovedEvent(session, 'enc_1', 'npc_1'));

      expect(() => {
        combat.removeCombatant({ encounterId: 'enc_1', combatantId: 'npc_1' });
      }).toThrow(new EncounterCombatantNotFoundError('npc_1'));
    });
  });

  describe('detachSubjectCombatants', () => {
    const banditSubject = bandit.subject;

    it('detaches every combatant of the subject, removed ones too, and empties the active place it held', () => {
      const banditTwo = { ...bandit, combatantId: 'npc_1b', displayName: 'Bandit Two' };
      const combat = givenHistory(
        ...started,
        new CombatantAddedEvent(session, 'enc_1', banditTwo),
        new CombatantRemovedEvent(session, 'enc_1', 'npc_1b'),
        new CombatTurnStartedEvent(session, 'enc_1', 'npc_1', 2),
        new ActionSlotOpenedEvent(session, 'enc_1', 'npc_1', 'main')
      );

      expect(combat.detachSubjectCombatants(banditSubject)).toEqual(['npc_1', 'npc_1b']);

      const encounter = combat.encounter('enc_1');
      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatantsDetachedEvent(session, 'enc_1', ['npc_1', 'npc_1b'], true)
      ]);
      expect(encounter?.combatants.map((combatant) => combatant.id)).toEqual(['pc_1']);
      expect(encounter?.activeCombatantId).toBeNull();
      expect(encounter?.activeTurnNumber).toBe(2);
    });

    it("keeps another subject's combatant in the active place, and reaches an ended encounter", () => {
      const active = givenHistory(...started);
      const ended = givenHistory(...started, new CombatEndedEvent(session, 'enc_1'));

      expect(active.detachSubjectCombatants(banditSubject)).toEqual(['npc_1']);
      expect(active.getUncommittedEvents()).toStrictEqual([
        new CombatantsDetachedEvent(session, 'enc_1', ['npc_1'], false)
      ]);
      expect(active.encounter('enc_1')?.activeCombatantId).toBe('pc_1');

      expect(ended.detachSubjectCombatants(banditSubject)).toEqual(['npc_1']);
      expect(ended.encounter('enc_1')?.combatants.map((combatant) => combatant.id)).toEqual([
        'pc_1'
      ]);
    });

    it('detaches the subject from every encounter of the session, ended ones too, one event per encounter', () => {
      // The bandit fled `enc_1`, which ended, and fights again in `enc_2` under the same combatant
      // id, taking the turn there; `enc_3` has only Nim.
      const combat = givenHistory(
        ...started,
        new CombatEndedEvent(session, 'enc_1'),
        new CombatStartedEvent(session, 'enc_2'),
        new CombatantAddedEvent(session, 'enc_2', nim),
        new CombatantAddedEvent(session, 'enc_2', bandit),
        new CombatTurnStartedEvent(session, 'enc_2', 'npc_1', 3),
        new ActionSlotOpenedEvent(session, 'enc_2', 'npc_1', 'main'),
        new CombatStartedEvent(session, 'enc_3'),
        new CombatantAddedEvent(session, 'enc_3', nim)
      );
      const rosterOf = (encounterId: string) =>
        combat.encounter(encounterId)?.combatants.map((combatant) => combatant.id);

      expect(combat.detachSubjectCombatants(banditSubject)).toEqual(['npc_1', 'npc_1']);

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatantsDetachedEvent(session, 'enc_1', ['npc_1'], false),
        new CombatantsDetachedEvent(session, 'enc_2', ['npc_1'], true)
      ]);
      expect(rosterOf('enc_1')).toEqual(['pc_1']);
      expect(rosterOf('enc_2')).toEqual(['pc_1']);
      expect(rosterOf('enc_3')).toEqual(['pc_1']);
      expect(combat.encounter('enc_1')?.status).toBe('ended');
      expect(combat.encounter('enc_2')?.activeCombatantId).toBeNull();
      expect(combat.encounter('enc_2')?.activeTurnNumber).toBe(3);
    });

    it('records nothing for a subject without combatants in any encounter of the session', () => {
      const combat = givenHistory(...started);

      expect(combat.detachSubjectCombatants({ kind: 'encounter_entity', id: 'npc_9' })).toEqual([]);
      expect(givenHistory().detachSubjectCombatants(banditSubject)).toEqual([]);
      expect(combat.getUncommittedEvents()).toEqual([]);
      expect(combat.encounter('enc_1')?.combatants).toHaveLength(2);
    });
  });

  describe('setInitiativeOrder', () => {
    it('records the order, which may rank a removed combatant and leaves the unranked without a place', () => {
      const combat = givenHistory(...started, new CombatantRemovedEvent(session, 'enc_1', 'npc_1'));
      const order = [{ combatantId: 'npc_1', rank: 1, tieBreaker: 3 }];

      combat.setInitiativeOrder({ encounterId: 'enc_1', order });

      const encounter = combat.encounter('enc_1');
      expect(combat.getUncommittedEvents()).toStrictEqual([
        new InitiativeOrderSetEvent(session, 'enc_1', order)
      ]);
      expect(encounter?.initiativeOrderVersion).toBe(2);
      expect(encounter?.combatant('pc_1')?.initiativeRank).toBeNull();
      expect(encounter?.combatant('npc_1')?.tieBreaker).toBe(3);
    });

    it('refuses an order that ranks a combatant outside the roster', () => {
      expect(() => {
        givenHistory(...started).setInitiativeOrder({
          encounterId: 'enc_1',
          order: [{ combatantId: 'ghost', rank: 1 }]
        });
      }).toThrow(new EncounterCombatantNotFoundError('ghost'));
    });
  });

  describe('advanceRound', () => {
    it("advances the encounter's counter without opening slots", () => {
      const combat = givenHistory(...started);

      combat.advanceRound({ encounterId: 'enc_1', counterKey: 'round', amount: 2 }, definitions);

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new RoundAdvancedEvent(session, 'enc_1', 'round', 2)
      ]);
      expect(combat.encounter('enc_1')?.counters.get('round')).toBe(3);
    });

    it('refuses an ended encounter before an unknown counter', () => {
      const combat = givenHistory(...started, new CombatEndedEvent(session, 'enc_1'));

      expect(() => {
        combat.advanceRound(
          { encounterId: 'enc_1', counterKey: 'exchange', amount: 1 },
          definitions
        );
      }).toThrow(new ActiveEncounterNotFoundError('enc_1'));
      expect(() => {
        givenHistory(...started).advanceRound(
          { encounterId: 'enc_1', counterKey: 'exchange', amount: 1 },
          definitions
        );
      }).toThrow(UnknownCombatDefinitionError.counter('exchange'));
    });
  });

  describe('combat turns', () => {
    it("starts a turn and opens the combatant's turn slots", () => {
      const combat = givenHistory(...started);

      combat.startCombatTurn(
        { encounterId: 'enc_1', combatantId: 'npc_1', turnNumber: 2 },
        definitions
      );

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatTurnStartedEvent(session, 'enc_1', 'npc_1', 2),
        new ActionSlotOpenedEvent(session, 'enc_1', 'npc_1', 'main')
      ]);
      expect(combat.encounter('enc_1')?.activeCombatantId).toBe('npc_1');
    });

    it('ends a turn without changing the active combatant', () => {
      const combat = givenHistory(...started);

      combat.endCombatTurn({ encounterId: 'enc_1', combatantId: 'pc_1', turnNumber: 1 });

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new CombatTurnEndedEvent(session, 'enc_1', 'pc_1', 1)
      ]);
      expect(combat.encounter('enc_1')?.activeCombatantId).toBe('pc_1');
    });

    it('refuses a turn for a combatant that no longer takes part', () => {
      const combat = givenHistory(...started, new CombatantRemovedEvent(session, 'enc_1', 'npc_1'));

      expect(() => {
        combat.startCombatTurn(
          { encounterId: 'enc_1', combatantId: 'npc_1', turnNumber: 2 },
          definitions
        );
      }).toThrow(new EncounterCombatantNotFoundError('npc_1'));
      expect(() => {
        combat.endCombatTurn({ encounterId: 'enc_1', combatantId: 'npc_1', turnNumber: 2 });
      }).toThrow(new EncounterCombatantNotFoundError('npc_1'));
    });
  });

  describe('consumeActionSlot', () => {
    it('consumes an open slot', () => {
      const combat = givenHistory(...started);

      combat.consumeActionSlot({ encounterId: 'enc_1', combatantId: 'pc_1', slotKey: 'main' });

      expect(combat.getUncommittedEvents()).toStrictEqual([
        new ActionSlotConsumedEvent(session, 'enc_1', 'pc_1', 'main')
      ]);
      expect(combat.encounter('enc_1')?.combatant('pc_1')?.actionSlots.get('main')).toBe(
        'consumed'
      );
    });

    it('refuses a consumed slot and one that never opened', () => {
      const combat = givenHistory(
        ...started,
        new ActionSlotConsumedEvent(session, 'enc_1', 'pc_1', 'main')
      );

      expect(() => {
        combat.consumeActionSlot({ encounterId: 'enc_1', combatantId: 'pc_1', slotKey: 'main' });
      }).toThrow(new ActionSlotNotOpenError('main'));
      expect(() => {
        combat.consumeActionSlot({ encounterId: 'enc_1', combatantId: 'npc_1', slotKey: 'main' });
      }).toThrow('Slot is not open: main');
    });
  });
});
