import type { TurnMetadata } from '@storywarden/shared/domain';
import type { PlayStorage } from './play-storage';

/** The session's events, oldest first, as the specs of play's turn and lifecycle handlers read them. */
export function sessionEvents(storage: PlayStorage, sessionId: string) {
  return storage.eventLog.listRecent(sessionId, 100).reverse();
}

/** Queues a pending narrative influence of `turn`, as `record_narrative_influence` does. */
export function queueInfluence(storage: PlayStorage, turn: TurnMetadata) {
  storage.narrative.pendingNarrativeInfluences.enqueue({
    explanationRef: `influence-of-${turn.turnId}`,
    turnId: turn.turnId,
    policyVersionId: turn.policyVersionId,
    stateIds: ['thread-1'],
    visibility: 'public',
    summary: 'The omen steers the party.'
  });
}
