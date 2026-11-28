/** The session's rest in progress is not the requested one, or no rest is in progress. */
export class ActiveRestNotFoundError extends Error {
  override readonly name = 'ActiveRestNotFoundError';

  constructor(readonly restStateId: string) {
    super(`Active rest not found: ${restStateId}`);
  }
}
