/**
 * A change to a session's combat was saved on top of a version that is no longer the session's
 * last: another change was saved after this one loaded the session. Nothing of it is stored.
 */
export class StaleCombatSessionError extends Error {
  override readonly name = 'StaleCombatSessionError';

  constructor(
    readonly sessionId: string,
    readonly loadedVersion: number,
    readonly storedVersion: number
  ) {
    super(
      `Combat of session ${sessionId} changed after it was loaded: loaded at progression ` +
        `sequence ${loadedVersion}, stored at ${storedVersion}`
    );
  }
}
