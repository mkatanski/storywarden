import type { IEvent } from '@nestjs/cqrs';
import type { CombatStateRepository } from '../../../application/ports/combat-state.repository';
import type { CombatSession } from '../../../domain/combat-session';
import { ActionSlotConsumedEvent } from '../../../domain/events/action-slot-consumed.event';
import { ActionSlotOpenedEvent } from '../../../domain/events/action-slot-opened.event';
import { CombatEndedEvent } from '../../../domain/events/combat-ended.event';
import { CombatStartedEvent } from '../../../domain/events/combat-started.event';
import { CombatTurnStartedEvent } from '../../../domain/events/combat-turn-started.event';
import { CombatantAddedEvent } from '../../../domain/events/combatant-added.event';
import { CombatantRemovedEvent } from '../../../domain/events/combatant-removed.event';
import { CombatantsDetachedEvent } from '../../../domain/events/combatants-detached.event';
import { InitiativeOrderSetEvent } from '../../../domain/events/initiative-order-set.event';
import { RestCompletedEvent } from '../../../domain/events/rest-completed.event';
import { RestInterruptedEvent } from '../../../domain/events/rest-interrupted.event';
import { RestStartedEvent } from '../../../domain/events/rest-started.event';
import { RoundAdvancedEvent } from '../../../domain/events/round-advanced.event';
import { TimeAdvancedEvent } from '../../../domain/events/time-advanced.event';
import { TravelPaceSetEvent } from '../../../domain/events/travel-pace-set.event';
import {
  combatantRow,
  counterRow,
  encounterRow,
  restRow,
  sessionRow,
  slotRows,
  travelRow
} from '../combat-session.mapper';

/** Keys that belong to an encounter: its combatants, or its counters. */
class EncounterKeys {
  private readonly keys = new Map<string, Set<string>>();

  add(encounterId: string, key: string): void {
    const keys = this.keys.get(encounterId) ?? new Set<string>();
    keys.add(key);
    this.keys.set(encounterId, keys);
  }

  *entries(): Generator<[encounterId: string, key: string]> {
    for (const [encounterId, keys] of this.keys) {
      for (const key of keys) {
        yield [encounterId, key];
      }
    }
  }
}

/**
 * The rows of the projected state that a batch of new events changes: only those, so a roster
 * change touches only the combatants it changes. A detachment is the exception: it rewrites its
 * encounter's whole roster, which deletes the detached combatants' rows with their action slots.
 */
class ReadModelChanges {
  readonly encounters = new Set<string>();
  readonly rosters = new Set<string>();
  readonly combatants = new EncounterKeys();
  readonly slots = new EncounterKeys();
  readonly counters = new EncounterKeys();
  readonly elapsed: Array<{ unit: string; amount: number }> = [];
  travels = false;
  rests = false;

  constructor(session: CombatSession, events: readonly IEvent[]) {
    for (const event of events) {
      this.collect(session, event);
    }
  }

  private collect(session: CombatSession, event: IEvent): void {
    if (
      event instanceof CombatStartedEvent ||
      event instanceof CombatEndedEvent ||
      event instanceof CombatTurnStartedEvent
    ) {
      this.encounters.add(event.encounterId);
    } else if (event instanceof CombatantAddedEvent) {
      this.combatants.add(event.encounterId, event.combatant.combatantId);
    } else if (event instanceof CombatantRemovedEvent) {
      this.encounters.add(event.encounterId);
      this.combatants.add(event.encounterId, event.combatantId);
      this.slots.add(event.encounterId, event.combatantId);
    } else if (event instanceof CombatantsDetachedEvent) {
      this.encounters.add(event.encounterId);
      this.rosters.add(event.encounterId);
    } else if (event instanceof InitiativeOrderSetEvent) {
      // A new order places every combatant of the roster, ranked or not.
      this.encounters.add(event.encounterId);
      for (const combatant of session.encounter(event.encounterId)?.combatants ?? []) {
        this.combatants.add(event.encounterId, combatant.id);
      }
    } else if (event instanceof RoundAdvancedEvent) {
      this.counters.add(event.encounterId, event.counterKey);
    } else if (event instanceof ActionSlotOpenedEvent || event instanceof ActionSlotConsumedEvent) {
      this.slots.add(event.encounterId, event.combatantId);
    } else if (event instanceof TimeAdvancedEvent) {
      this.elapsed.push({ unit: event.unit, amount: event.amount });
    } else if (event instanceof TravelPaceSetEvent) {
      this.travels = true;
    } else if (
      event instanceof RestStartedEvent ||
      event instanceof RestCompletedEvent ||
      event instanceof RestInterruptedEvent
    ) {
      this.rests = true;
    }
  }
}

/**
 * Writes the projected state that `events`, the session's new events, change, with the values
 * the session holds after them, and moves the session's last sequence to `lastSequence`. Rows go
 * in the order their immediate foreign keys need: encounters before their combatants.
 */
export function writeReadModelChanges(
  state: CombatStateRepository,
  session: CombatSession,
  events: readonly IEvent[],
  lastSequence: number
): void {
  const changes = new ReadModelChanges(session, events);

  for (const encounterId of changes.encounters) {
    const encounter = session.encounter(encounterId);
    if (encounter) {
      state.upsertEncounter(encounterRow(session, encounter));
    }
  }

  for (const encounterId of changes.rosters) {
    const encounter = session.encounter(encounterId);
    if (encounter) {
      state.replaceCombatants(encounterId, encounter.combatants.map(combatantRow));
    }
  }

  for (const [encounterId, combatantId] of changes.combatants.entries()) {
    const combatant = session.encounter(encounterId)?.combatant(combatantId);
    if (combatant) {
      state.upsertCombatant(encounterId, combatantRow(combatant));
    }
  }

  for (const [encounterId, combatantId] of changes.slots.entries()) {
    const combatant = session.encounter(encounterId)?.combatant(combatantId);
    if (combatant) {
      state.replaceCombatantSlots(encounterId, combatantId, slotRows(combatant));
    }
  }

  for (const [encounterId, counterKey] of changes.counters.entries()) {
    const encounter = session.encounter(encounterId);
    const value = encounter?.counters.get(counterKey);
    if (encounter && value !== undefined) {
      state.setCounter(counterRow(encounter, counterKey, value));
    }
  }

  // The table adds each increment to the unit's total, as a time record adds to the session's.
  for (const { unit, amount } of changes.elapsed) {
    state.addElapsed({ scopeType: 'session', scopeId: session.id, unit, amount });
  }

  // A new travel or rest can end the one before it, so every travel or rest of the session is
  // written; the session has a few.
  if (changes.travels) {
    for (const travel of session.travels) {
      state.upsertTravelState(travelRow(session, travel));
    }
  }

  if (changes.rests) {
    for (const rest of session.rests) {
      state.upsertRestState(restRow(session, rest));
    }
  }

  state.upsertSession(sessionRow(session, lastSequence));
}
