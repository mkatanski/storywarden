import type { RunResult } from '@storywarden/core/database';
import type { Visibility } from '@storywarden/shared/domain';
import type {
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRow
} from '../../domain/pending-narrative-influence.types';

/** Input of `PendingNarrativeInfluenceRepository.enqueue`. */
export type EnqueuePendingNarrativeInfluenceInput = {
  explanationRef: string;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  summary: string;
};

/**
 * Narrative influences recorded during a turn, waiting for the turn's GM response before they
 * are finalized into explanations. Each one is keyed by its explanation ref.
 */
export abstract class PendingNarrativeInfluenceRepository {
  /** Stores the influence and returns it as read back. */
  abstract enqueue(input: EnqueuePendingNarrativeInfluenceInput): PendingNarrativeInfluenceRow;
  /** Oldest first, then by explanation ref. */
  abstract listByTurn(turnId: string): PendingNarrativeInfluenceRow[];
  /**
   * The influences of the session's turns that have a GM response event, with that event's id,
   * in turn order.
   */
  abstract listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[];
  abstract deleteByTurn(turnId: string): RunResult;
}
