import type { TurnMetadata, Visibility } from '@storywarden/shared/domain';

/**
 * How an appended event is stored: who may see it, and the GM turn it belongs to. Both are
 * required, so a caller cannot leave the turn out by accident: a handler passes `session.turn`,
 * the turn in progress if there is one, and an event that by its nature belongs to no turn says so
 * with `turn: undefined`.
 */
export type AppendEventOptions = {
  readonly visibility: Visibility;
  readonly turn: TurnMetadata | undefined;
  /**
   * The event settles a turn that failed, so the event log takes it in a failed turn, and in a
   * session that has ended, as well as in a turn in progress; never in a completed turn. Only the
   * writes that close what an earlier process left ask for it: the `turn_abandoned` entry of a turn
   * abandoned when its session opens again, and the `narrative_influence_recorded` entries that the
   * drain finalizes for a turn that failed after its GM response. Every other event with a turn
   * leaves it out, and lands only in a turn in progress of a session that is open.
   */
  readonly settlesFailedTurn?: boolean;
};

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

/**
 * One entry of a session's owner audit: a structured explanation, or an event without one, a roll
 * or an event the players do not see.
 */
export type OwnerAuditItem = OwnerAuditEntry | AuditEventEntry;

export type TurnExplanationDossier = {
  turnId: string;
  sequence: number;
  policyVersionId: number;
  currentActivePolicyVersion: number;
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  /**
   * The turn's owner audit, as `/audit` lists a session's: its structured explanations, and the
   * rolls and hidden events that no explanation covers, newest first.
   */
  audit: OwnerAuditItem[];
};
