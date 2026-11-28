/** A request to remove or expire effects is malformed, whatever the effects' state. */
export class InvalidEffectRequestError extends Error {
  override readonly name = 'InvalidEffectRequestError';

  private constructor(message: string) {
    super(message);
  }

  /** An effect state id is blank. */
  static stateId(): InvalidEffectRequestError {
    return new InvalidEffectRequestError('Invalid effect state id');
  }

  /** What passed is not time, a counter's steps or a completed recovery. */
  static expiryContext(): InvalidEffectRequestError {
    return new InvalidEffectRequestError('Invalid effect expiry context');
  }

  /** One expiry updates an effect's duration at most once. */
  static duplicateDurationUpdate(effectStateId: string): InvalidEffectRequestError {
    return new InvalidEffectRequestError(
      `Duplicate duration update for effect state ${effectStateId}`
    );
  }

  /** One expiry either ends an effect or counts it down. */
  static expiredAndUpdated(effectStateId: string): InvalidEffectRequestError {
    return new InvalidEffectRequestError(
      `Effect state ${effectStateId} cannot be both expired and duration-updated`
    );
  }
}
