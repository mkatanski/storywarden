import type { Visibility } from '@storywarden/shared/domain';

/** The turn an appended event belongs to. A policy version needs a turn id. */
export type EventMetadata = { turnId?: string; policyVersionId?: number };

export type AuditEventEntry = {
  eventId: number;
  kind: string;
  payload: unknown;
  visibility: Visibility;
  turnId: string | null;
  policyVersionId: number | null;
  createdAt?: string | null;
};

export type OwnerAuditEntry = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  createdAt: string;
};

/** One entry of a session's owner audit: a structured explanation, or a hidden event without one. */
export type OwnerAuditItem = OwnerAuditEntry | AuditEventEntry;

export type TurnExplanationDossier = {
  turnId: string;
  sequence: number;
  policyVersionId: number;
  currentActivePolicyVersion: number;
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  explanations: OwnerAuditEntry[];
};
