import { TurnEndedError } from './turn-ended.error';
import type { TurnStatus } from './turn.types';

/** A turn as a write into it finds it: its status, and its session's. */
export type TurnWriteTarget = {
  readonly turnId: string;
  readonly status: TurnStatus;
  readonly sessionId: string;
  readonly sessionStatus: 'open' | 'closed';
};

/**
 * Throws `TurnEndedError` unless the turn takes the write: a write lands only in a turn in progress
 * of a session that is open. A write that settles a failed turn (`settlesFailedTurn`, which only
 * the writes that close what an earlier process left ask for) may also land in a failed turn, and
 * in a session that has ended, but never in a completed turn.
 */
export function assertTurnTakesWrites(
  { turnId, status, sessionId, sessionStatus }: TurnWriteTarget,
  settlesFailedTurn: boolean
): void {
  if (!settlesFailedTurn && sessionStatus === 'closed') {
    throw TurnEndedError.sessionEnded(sessionId, turnId);
  }

  if (status === 'completed') {
    throw TurnEndedError.turnCompleted(turnId);
  }

  if (status === 'failed' && !settlesFailedTurn) {
    throw TurnEndedError.turnFailed(turnId);
  }
}
