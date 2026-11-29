/**
 * A session ends once, and nothing plays in it after that: it takes no wrap-up any more, and an
 * external GM's call that would run outside a turn is refused.
 */
export class SessionEndedError extends Error {
  override readonly name = 'SessionEndedError';

  constructor(sessionId: string) {
    super(`Session ${sessionId} has ended`);
  }
}
