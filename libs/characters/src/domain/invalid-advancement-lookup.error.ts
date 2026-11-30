/**
 * A lookup does not have the shape its advancement provider's `lookupSchema` asks for: the app's
 * wiring is wrong, not a character's data, so it is never treated as one character's failure.
 */
export class InvalidAdvancementLookupError extends Error {
  override readonly name = 'InvalidAdvancementLookupError';

  constructor(
    readonly providerId: string,
    problem: string,
    cause: unknown
  ) {
    super(`Invalid lookup for advancement-derived-state provider ${providerId}: ${problem}`, {
      cause
    });
  }
}
