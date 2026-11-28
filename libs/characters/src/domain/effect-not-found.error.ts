/** A request names an applied effect that does not exist, or that is no longer active. */
export class EffectNotFoundError extends Error {
  override readonly name = 'EffectNotFoundError';

  private constructor(message: string) {
    super(message);
  }

  /** No effect was ever applied under the id. */
  static stored(effectStateId: string): EffectNotFoundError {
    return new EffectNotFoundError(`Effect state not found: ${effectStateId}`);
  }

  /** No active effect has the id: it never existed, or it ended. */
  static active(effectStateId: string): EffectNotFoundError {
    return new EffectNotFoundError(`Active effect not found: ${effectStateId}`);
  }
}
