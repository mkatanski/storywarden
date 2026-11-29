import type { IEvent } from '@nestjs/cqrs';
import type { RecordedEvent } from '@storywarden/shared/domain';
import { ActionSlotConsumedEvent } from '../../domain/events/action-slot-consumed.event';
import { ActionSlotOpenedEvent } from '../../domain/events/action-slot-opened.event';
import { CombatEndedEvent } from '../../domain/events/combat-ended.event';
import { CombatStartedEvent } from '../../domain/events/combat-started.event';
import { CombatTurnEndedEvent } from '../../domain/events/combat-turn-ended.event';
import { CombatTurnStartedEvent } from '../../domain/events/combat-turn-started.event';
import { CombatantAddedEvent } from '../../domain/events/combatant-added.event';
import { CombatantRemovedEvent } from '../../domain/events/combatant-removed.event';
import { CombatantsDetachedEvent } from '../../domain/events/combatants-detached.event';
import { InitiativeOrderSetEvent } from '../../domain/events/initiative-order-set.event';
import { RestCompletedEvent } from '../../domain/events/rest-completed.event';
import { RestInterruptedEvent } from '../../domain/events/rest-interrupted.event';
import { RestStartedEvent } from '../../domain/events/rest-started.event';
import { RoundAdvancedEvent } from '../../domain/events/round-advanced.event';
import { TimeAdvancedEvent } from '../../domain/events/time-advanced.event';
import { TravelPaceSetEvent } from '../../domain/events/travel-pace-set.event';
import type {
  ProgressionRecord,
  ProgressionRecordByKind,
  ProgressionRecordDraft,
  ProgressionRecordKind
} from '../../domain/progression-record.types';

// Converts between the events of a combat session and its progression records, one record kind
// per event class. An encounter record is scoped to its encounter, an action slot record to its
// combatant, and a time, travel or rest record to its session.

/** The events a progression record replays as. */
export type ProgressionEvent =
  | CombatStartedEvent
  | CombatEndedEvent
  | CombatantAddedEvent
  | CombatantRemovedEvent
  | CombatantsDetachedEvent
  | InitiativeOrderSetEvent
  | RoundAdvancedEvent
  | CombatTurnStartedEvent
  | CombatTurnEndedEvent
  | ActionSlotOpenedEvent
  | ActionSlotConsumedEvent
  | TimeAdvancedEvent
  | TravelPaceSetEvent
  | RestStartedEvent
  | RestCompletedEvent
  | RestInterruptedEvent;

type EventOfRecord = {
  [Kind in ProgressionRecordKind]: (record: ProgressionRecordByKind[Kind]) => ProgressionEvent;
};

// What each record kind replays as. An encounter record names its encounter by its scope, as the
// projection read it; a slot record names its encounter and combatant in its payload.
const eventOfRecord: EventOfRecord = {
  combat_started: (record) => new CombatStartedEvent(record.sessionId, record.scopeId),
  combat_ended: (record) => new CombatEndedEvent(record.sessionId, record.scopeId),
  combatant_added: (record) =>
    new CombatantAddedEvent(record.sessionId, record.scopeId, record.payload),
  combatant_removed: (record) =>
    new CombatantRemovedEvent(record.sessionId, record.scopeId, record.payload.combatantId),
  combatants_detached: ({ sessionId, scopeId, payload }) =>
    new CombatantsDetachedEvent(
      sessionId,
      scopeId,
      payload.combatantIds,
      payload.activeCombatantCleared
    ),
  initiative_order_set: (record) =>
    new InitiativeOrderSetEvent(record.sessionId, record.scopeId, record.payload.order),
  round_advanced: ({ sessionId, scopeId, payload }) =>
    new RoundAdvancedEvent(sessionId, scopeId, payload.counterKey, payload.amount),
  turn_started: ({ sessionId, scopeId, payload }) =>
    new CombatTurnStartedEvent(sessionId, scopeId, payload.combatantId, payload.turnNumber),
  turn_ended: ({ sessionId, scopeId, payload }) =>
    new CombatTurnEndedEvent(sessionId, scopeId, payload.combatantId, payload.turnNumber),
  action_slot_opened: ({ sessionId, payload }) =>
    new ActionSlotOpenedEvent(sessionId, payload.encounterId, payload.combatantId, payload.slotKey),
  action_slot_consumed: ({ sessionId, payload }) =>
    new ActionSlotConsumedEvent(
      sessionId,
      payload.encounterId,
      payload.combatantId,
      payload.slotKey
    ),
  time_advanced: ({ sessionId, payload }) =>
    new TimeAdvancedEvent(sessionId, payload.unit, payload.amount),
  travel_pace_set: ({ sessionId, payload }) =>
    new TravelPaceSetEvent(sessionId, payload.travelStateId, payload.paceId),
  rest_started: ({ sessionId, payload }) =>
    new RestStartedEvent(sessionId, payload.restStateId, payload.restKindId, payload.subjects),
  rest_completed: ({ sessionId, payload }) => new RestCompletedEvent(sessionId, payload),
  rest_interrupted: ({ sessionId, payload }) =>
    new RestInterruptedEvent(sessionId, payload.restStateId, payload.restKindId)
};

function eventOfKind<Kind extends ProgressionRecordKind>(
  kind: Kind,
  record: ProgressionRecordByKind[Kind]
): ProgressionEvent {
  return eventOfRecord[kind](record);
}

/** The event a stored record replays as, at the record's place in its session's stream. */
export function toRecordedEvent(record: ProgressionRecord): RecordedEvent<ProgressionEvent> {
  return { position: record.sequence, event: eventOfKind(record.kind, record) };
}

function encounterScopedDraft(event: IEvent): ProgressionRecordDraft | undefined {
  if (event instanceof CombatStartedEvent || event instanceof CombatEndedEvent) {
    return {
      scopeType: 'encounter',
      scopeId: event.encounterId,
      kind: event instanceof CombatStartedEvent ? 'combat_started' : 'combat_ended',
      payload: { encounterId: event.encounterId }
    };
  }

  if (event instanceof CombatantAddedEvent) {
    const { encounterId, combatant } = event;
    return {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: 'combatant_added',
      payload: combatant
    };
  }

  if (event instanceof CombatantRemovedEvent) {
    const { encounterId, combatantId } = event;
    return {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: 'combatant_removed',
      payload: { combatantId }
    };
  }

  if (event instanceof CombatantsDetachedEvent) {
    const { encounterId, combatantIds, activeCombatantCleared } = event;
    return {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: 'combatants_detached',
      payload: { combatantIds: [...combatantIds], activeCombatantCleared }
    };
  }

  if (event instanceof InitiativeOrderSetEvent) {
    return {
      scopeType: 'encounter',
      scopeId: event.encounterId,
      kind: 'initiative_order_set',
      payload: { order: [...event.order] }
    };
  }

  if (event instanceof RoundAdvancedEvent) {
    const { encounterId, counterKey, amount } = event;
    return {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: 'round_advanced',
      payload: { counterKey, amount }
    };
  }

  if (event instanceof CombatTurnStartedEvent || event instanceof CombatTurnEndedEvent) {
    const { encounterId, combatantId, turnNumber } = event;
    return {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: event instanceof CombatTurnStartedEvent ? 'turn_started' : 'turn_ended',
      payload: { combatantId, turnNumber }
    };
  }

  return undefined;
}

function combatantOrSessionScopedDraft(event: IEvent): ProgressionRecordDraft | undefined {
  if (event instanceof ActionSlotOpenedEvent || event instanceof ActionSlotConsumedEvent) {
    const { encounterId, combatantId, slotKey } = event;
    return {
      scopeType: 'combatant',
      scopeId: combatantId,
      kind: event instanceof ActionSlotOpenedEvent ? 'action_slot_opened' : 'action_slot_consumed',
      payload: { encounterId, combatantId, slotKey }
    };
  }

  if (event instanceof TimeAdvancedEvent) {
    const { sessionId, unit, amount } = event;
    return {
      scopeType: 'session',
      scopeId: sessionId,
      kind: 'time_advanced',
      payload: { unit, amount }
    };
  }

  if (event instanceof TravelPaceSetEvent) {
    const { sessionId, travelStateId, paceId } = event;
    return {
      scopeType: 'session',
      scopeId: sessionId,
      kind: 'travel_pace_set',
      payload: { travelStateId, paceId }
    };
  }

  if (event instanceof RestStartedEvent) {
    const { sessionId, restStateId, restKindId, subjects } = event;
    return {
      scopeType: 'session',
      scopeId: sessionId,
      kind: 'rest_started',
      payload: { restStateId, restKindId, subjects: [...subjects] }
    };
  }

  if (event instanceof RestCompletedEvent) {
    const { sessionId, completion } = event;
    return {
      scopeType: 'session',
      scopeId: sessionId,
      kind: 'rest_completed',
      payload: completion
    };
  }

  if (event instanceof RestInterruptedEvent) {
    const { sessionId, restStateId, restKindId } = event;
    return {
      scopeType: 'session',
      scopeId: sessionId,
      kind: 'rest_interrupted',
      payload: { restStateId, restKindId }
    };
  }

  return undefined;
}

/** The progression record that stores a new event of a combat session, before it is numbered. */
export function toProgressionRecordDraft(event: IEvent): ProgressionRecordDraft {
  const draft = encounterScopedDraft(event) ?? combatantOrSessionScopedDraft(event);

  if (!draft) {
    throw new Error(`No progression record stores the event ${event.constructor.name}`);
  }

  return draft;
}
