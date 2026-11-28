/** A state change names no reason: its reason code is missing or blank. */
export class InvalidReasonCodeError extends Error {
  override readonly name = 'InvalidReasonCodeError';

  constructor() {
    super('reasonCode must be a non-empty string');
  }
}
