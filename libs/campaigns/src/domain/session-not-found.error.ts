/** No session has the id a command names. */
export class SessionNotFoundError extends Error {
  override readonly name = 'SessionNotFoundError';

  constructor(readonly sessionId: string) {
    super(`Missing session: ${sessionId}`);
  }
}
