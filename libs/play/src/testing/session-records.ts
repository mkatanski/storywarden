import { z } from 'zod';
import type { TurnMetadata } from '@storywarden/shared/domain';
import type { PlayStorage } from './play-storage';

const turnRows = z.array(
  z.object({
    id: z.string(),
    status: z.string(),
    playerInputEventId: z.number().nullable(),
    gmResponseEventId: z.number().nullable()
  })
);

/** The session's events, oldest first, as the specs of play's turn and lifecycle handlers read them. */
export function sessionEvents(storage: PlayStorage, sessionId: string) {
  return storage.eventLog.listRecent(sessionId, 100).reverse();
}

/** The session's turns, oldest first: their status and the events that began and answered them. */
export function sessionTurns(storage: PlayStorage, sessionId: string) {
  return turnRows.parse(
    storage.db
      .prepare(
        `SELECT id, status, player_input_event_id AS playerInputEventId,
           gm_response_event_id AS gmResponseEventId
         FROM turns WHERE session_id = ? ORDER BY sequence`
      )
      .all(sessionId)
  );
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
