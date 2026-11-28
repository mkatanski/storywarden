import { ValueObject } from '@storywarden/shared/domain';
import { InvalidResourceChangeError } from '../invalid-resource-change.error';

/** How much a spend or a restore moves: a positive whole number. */
export class ResourceAmount extends ValueObject<number> {
  private constructor(value: number) {
    super(value);
  }

  /** The amount, or `InvalidResourceChangeError` when `input` is not a positive integer. */
  static of(input: number): ResourceAmount {
    if (!Number.isInteger(input) || input <= 0) {
      throw InvalidResourceChangeError.amountNotPositive();
    }

    return new ResourceAmount(input);
  }

  get amount(): number {
    return this.value;
  }
}
