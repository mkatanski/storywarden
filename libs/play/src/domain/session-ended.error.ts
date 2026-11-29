/**
 * A session ends once, and nothing plays in it after that: it takes no wrap-up any more, nor an
 * external GM's read-only call outside a turn, which opens no turn for audit to refuse.
 */
export class SessionEndedError extends Error {
  override readonly name = 'SessionEndedError';

  constructor(sessionId: string) {
    super(`Session ${sessionId} has ended`);
  }
}
