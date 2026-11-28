/**
 * A term of a profile's summed value reads a sheet path that holds no number, and the term has no
 * numeric default.
 */
export class UnresolvedTermError extends Error {
  override readonly name = 'UnresolvedTermError';

  constructor(readonly label: string) {
    super(`Resolution term "${label}" did not resolve to a number`);
  }
}
