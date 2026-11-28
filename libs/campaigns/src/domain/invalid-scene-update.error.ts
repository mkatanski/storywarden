/** A scene update would leave the session's scene without a location or a title. */
export class InvalidSceneUpdateError extends Error {
  override readonly name = 'InvalidSceneUpdateError';

  constructor() {
    super('Scene updates must include non-empty location and title');
  }
}
