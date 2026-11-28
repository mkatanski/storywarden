import type { OwnerAuditEntry } from '@storywarden/audit';
import type { PendingNarrativeInfluenceRow } from './pending-narrative-influence.types';

/** How the GM says narrative state influenced the turn in progress. */
export type RecordNarrativeInfluenceInput = {
  stateIds: string[];
  /** The event the influence led to; without it, the influence waits for the turn's response. */
  outcomeEventId?: number;
  summary: string;
};

/**
 * A recorded influence: its owner-audit explanation, or the pending influence, whose event ids are
 * null until the turn finalizes it.
 */
export type RecordedNarrativeInfluence =
  | (PendingNarrativeInfluenceRow & { eventId: null; outcomeEventId: null })
  | (OwnerAuditEntry & { decisionKind: 'narrative_influence' });
