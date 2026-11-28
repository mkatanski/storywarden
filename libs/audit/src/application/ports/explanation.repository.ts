import type { Visibility } from '@storywarden/shared/domain';
import type { OwnerAuditEntry } from '../../domain/audit.types';

export type CreateExplanationInput = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId?: number | null;
};

/** Structured explanations of hidden mechanics, each linked to one event of a recorded turn. */
export abstract class ExplanationRepository {
  abstract create(input: CreateExplanationInput): OwnerAuditEntry;
  /** Newest first. */
  abstract listBySession(sessionId: string): OwnerAuditEntry[];
  /** Oldest first. */
  abstract listByTurn(turnId: string): OwnerAuditEntry[];
}
