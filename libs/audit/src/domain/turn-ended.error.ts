import type { TurnStatus } from './turn.types';

/**
 * A write into a turn that has ended, or into a turn whose session has ended. Nothing of the change
 * that made the write is saved. Within one process it cannot happen; a second process on the same
 * session can cause it, by abandoning the turn when it opens the session, or by ending the session.
 * The message says what the GM does next.
 */
export class TurnEndedError extends Error {
  override readonly name = 'TurnEndedError';

  private constructor(message: string) {
    super(message);
  }

  /** The turn completed or failed, or another process that opened its session abandoned it. */
  static ofTurn(turnId: string, status: Exclude<TurnStatus, 'in_progress'>): TurnEndedError {
    return new TurnEndedError(
      `Turn ${turnId} has already ${status}, so nothing more can be recorded in it, and this ` +
        'change was not saved. The session may have been opened somewhere else since. Begin a ' +
        'new turn, then make the change again.'
    );
  }

  /** The turn's session ended, here or in another process, while the turn was still in progress. */
  static ofSession(sessionId: string, turnId: string): TurnEndedError {
    return new TurnEndedError(
      `Session ${sessionId} has ended, so nothing more can be recorded in its turn ${turnId}, ` +
        "and this change was not saved. Open the campaign's next session to keep playing."
    );
  }
}
