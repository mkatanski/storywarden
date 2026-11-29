/**
 * A GM turn cannot change as asked: a begun turn is still in progress, no turn was begun, no turn
 * is in progress at all, or not the one named. The message says what the GM does next.
 */
export class GmTurnError extends Error {
  override readonly name = 'GmTurnError';

  private constructor(message: string) {
    super(message);
  }

  /** A turn begun with the player's input ends before the next turn, the opening or the wrap-up. */
  static inProgress(turnId: string): GmTurnError {
    return new GmTurnError(`Turn ${turnId} is still in progress: complete or fail it first`);
  }

  /** Completing records the narration that answers the player's input, so a turn must be begun. */
  static notBegun(): GmTurnError {
    return new GmTurnError("No turn was begun with the player's input: begin a turn first");
  }

  /** Failing needs a turn in progress, begun or implicit. */
  static noneInProgress(): GmTurnError {
    return new GmTurnError('No turn is in progress');
  }

  /** Failing a named turn needs that turn in progress, not one that came after it. */
  static notInProgress(turnId: string): GmTurnError {
    return new GmTurnError(`Turn ${turnId} is not in progress`);
  }
}
