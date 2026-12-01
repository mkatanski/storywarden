/**
 * Dice notation that reads, but whose number of dice, number of faces or modifier is outside the
 * limits `DiceExpression` sets: `broken` says which number broke its limit, and `limits` states
 * all three, so the GM can write notation that rolls.
 */
export class DiceNotationOutOfLimitsError extends Error {
  override readonly name = 'DiceNotationOutOfLimitsError';

  constructor(
    readonly notation: string,
    broken: string,
    limits: string
  ) {
    super(`Dice notation ${notation} is out of limits: ${broken}. Use ${limits}.`);
  }
}
