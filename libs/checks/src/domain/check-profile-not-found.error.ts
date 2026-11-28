/**
 * The pinned module has no resolution profile with the requested id, or its profile with that id
 * resolves another kind of request (a save profile named by a check, for example).
 */
export class CheckProfileNotFoundError extends Error {
  override readonly name = 'CheckProfileNotFoundError';

  constructor(readonly profileId: string) {
    super(`Resolution profile not found: ${profileId}`);
  }
}
