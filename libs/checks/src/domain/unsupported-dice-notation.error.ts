/**
 * Dice notation that is not `<count>d<faces>`, optionally followed by `+<n>` or `-<n>`, with spaces
 * only around the sign and around the whole notation.
 */
export class UnsupportedDiceNotationError extends Error {
  override readonly name = 'UnsupportedDiceNotationError';

  constructor(readonly notation: string) {
    super(`Unsupported dice notation: ${notation}`);
  }
}
