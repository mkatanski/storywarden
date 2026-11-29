import type { EventLogRepository } from '@storywarden/audit';
import type { SessionContext, Visibility } from '@storywarden/shared/domain';
import { NarrativeConsequenceRecordedEvent } from '../../domain/events/narrative-consequence-recorded.event';
import { NarrativeRefRegisteredEvent } from '../../domain/events/narrative-ref-registered.event';
import { NarrativeStatePromotedEvent } from '../../domain/events/narrative-state-promoted.event';
import { NarrativeStateResolvedEvent } from '../../domain/events/narrative-state-resolved.event';
import { NarrativeThreadChangedEvent } from '../../domain/events/narrative-thread-changed.event';
import { RelationshipStateChangedEvent } from '../../domain/events/relationship-state-changed.event';

/** An event a narrative ref or state records, each of which the event log mirrors. */
export type NarrativeChangeEvent =
  | NarrativeRefRegisteredEvent
  | RelationshipStateChangedEvent
  | NarrativeConsequenceRecordedEvent
  | NarrativeThreadChangedEvent
  | NarrativeStatePromotedEvent
  | NarrativeStateResolvedEvent;

/**
 * The event-log entry that mirrors `event`: its kind, and the visibility of the state it changed.
 * A registered ref is owner-audit material.
 */
function auditEntryOf(event: NarrativeChangeEvent): { kind: string; visibility: Visibility } {
  if (event instanceof NarrativeRefRegisteredEvent) {
    return { kind: 'narrative_ref_registered', visibility: 'owner_audit' };
  }

  const { visibility } = event.payload;

  if (event instanceof RelationshipStateChangedEvent) {
    return { kind: 'relationship_state_changed', visibility };
  }

  if (event instanceof NarrativeConsequenceRecordedEvent) {
    return { kind: 'narrative_consequence_recorded', visibility };
  }

  if (event instanceof NarrativeThreadChangedEvent) {
    return { kind: 'narrative_thread_changed', visibility };
  }

  if (event instanceof NarrativeStatePromotedEvent) {
    return { kind: 'narrative_state_promoted', visibility };
  }

  return { kind: 'narrative_state_resolved', visibility };
}

/**
 * Mirrors each change an aggregate recorded into the session's event log, with the event's payload,
 * in the turn in progress when there is one. It runs inside the command's transaction, after the
 * aggregate was saved, and reads `session.turn` only here: a request that fails never reads the
 * turn.
 */
export function appendNarrativeAudit(
  eventLog: EventLogRepository,
  session: SessionContext,
  events: readonly NarrativeChangeEvent[]
): void {
  for (const event of events) {
    const { kind, visibility } = auditEntryOf(event);

    eventLog.append(session.sessionId, kind, event.payload, { visibility, turn: session.turn });
  }
}
