/** Why a write into a turn was refused: the turn completed or failed, or its session ended. */
export type TurnEndedReason = 'turn_completed' | 'turn_failed' | 'session_ended';

/**
 * A write into a turn that has ended, or into a turn whose session has ended; `reason` says which.
 * Nothing of the change that made the write is saved. Within one process it cannot happen; a
 * second process on the same session can cause it, by abandoning the turn when it opens the
 * session, or by ending the session. The message says what the GM does next.
 */
export class TurnEndedError extends Error {
  override readonly name = 'TurnEndedError';

  private constructor(
    readonly reason: TurnEndedReason,
    message: string
  ) {
    super(message);
  }

  /** The turn completed, so it takes no more changes. */
  static turnCompleted(turnId: string): TurnEndedError {
    return new TurnEndedError(
      'turn_completed',
      `Turn ${turnId} has already completed, so nothing more can be recorded in it, and this ` +
        'change was not saved. Begin a new turn, then make the change again.'
    );
  }

  /** The turn failed, or another process that opened its session since abandoned it. */
  static turnFailed(turnId: string): TurnEndedError {
    return new TurnEndedError(
      'turn_failed',
      `Turn ${turnId} has already failed, so nothing more can be recorded in it, and this change ` +
        'was not saved. It may have been abandoned because the session was opened somewhere ' +
        'else. Begin a new turn, then make the change again.'
    );
  }

  /** The turn's session ended, here or in another process, while the turn was still in progress. */
  static sessionEnded(sessionId: string, turnId: string): TurnEndedError {
    return new TurnEndedError(
      'session_ended',
      `Session ${sessionId} has ended, so nothing more can be recorded in its turn ${turnId}, ` +
        "and this change was not saved. Open the campaign's next session to keep playing."
    );
  }
}
