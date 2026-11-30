import type { KidSafetyLevel } from './policy/policy.types';

/**
 * A policy change under the kid safety floor would make the campaign's kid safety level less
 * cautious than the active version's. The message is the text the owner reads, and names where
 * the owner can still lower it.
 */
export class KidSafetyLevelLoweredError extends Error {
  override readonly name = 'KidSafetyLevelLoweredError';

  constructor(floor: KidSafetyLevel, level: KidSafetyLevel) {
    super(
      `This change would lower the campaign's kid safety level from ${floor} to ${level}, which ` +
        "only the campaign's owner can do, in the terminal app (/policy) or in the campaign's " +
        'policy file.'
    );
  }
}
