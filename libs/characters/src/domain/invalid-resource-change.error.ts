/** A resource change asks for an amount or a value the resource cannot take. */
export class InvalidResourceChangeError extends Error {
  override readonly name = 'InvalidResourceChangeError';

  private constructor(message: string) {
    super(message);
  }

  /** A spend or a restore moves a positive whole amount. */
  static amountNotPositive(): InvalidResourceChangeError {
    return new InvalidResourceChangeError('amount must be a positive integer');
  }

  /** A set value lies between zero and the resource's maximum. */
  static valueOutOfRange(maxValue: number): InvalidResourceChangeError {
    return new InvalidResourceChangeError(`value must be between 0 and ${maxValue}`);
  }

  /** A spend takes no more than the resource holds. */
  static insufficient(
    resourceId: string,
    amount: number,
    currentValue: number
  ): InvalidResourceChangeError {
    return new InvalidResourceChangeError(
      `Cannot spend ${amount} from ${resourceId}; current value is ${currentValue}`
    );
  }
}
