/**
 * A runtime duration is malformed, or a duration update does not count the effect down the way
 * its definition lets it run.
 */
export class InvalidEffectDurationError extends Error {
  override readonly name = 'InvalidEffectDurationError';

  private constructor(message: string) {
    super(message);
  }

  /** The duration is not one of the runtime duration shapes, or a stored one is not JSON. */
  static malformed(): InvalidEffectDurationError {
    return new InvalidEffectDurationError('Invalid runtime duration');
  }

  /** The update changes the duration's kind, unit, counter or recovery, or does not shorten it. */
  static update(effectStateId: string): InvalidEffectDurationError {
    return new InvalidEffectDurationError(
      `Invalid duration update for effect state ${effectStateId}`
    );
  }
}
