import { ValueObject } from '@storywarden/shared/domain';
import { InvalidResourceChangeError } from '../invalid-resource-change.error';
import type { ResourceAmount } from './resource-amount';

/** The current and maximum value of a resource, as its state and its changes report them. */
export type ResourcePoolValues = { currentValue: number; maxValue: number };

/**
 * What a resource holds: a current value between zero and its maximum. A spend may not take more
 * than the pool holds, a restore stops at the maximum, and a set value must lie in the range.
 */
export class ResourcePool extends ValueObject<ResourcePoolValues> {
  private constructor(value: ResourcePoolValues) {
    super(value);
  }

  /** A pool as a subject's stored state holds it. */
  static of(currentValue: number, maxValue: number): ResourcePool {
    return new ResourcePool({ currentValue, maxValue });
  }

  get currentValue(): number {
    return this.value.currentValue;
  }

  get maxValue(): number {
    return this.value.maxValue;
  }

  /** How much a restore to the maximum adds. */
  get missing(): number {
    return this.value.maxValue - this.value.currentValue;
  }

  /**
   * The pool after spending `amount`, or `InvalidResourceChangeError` naming `resourceId` when it
   * holds less.
   */
  spend(amount: ResourceAmount, resourceId: string): ResourcePool {
    if (amount.amount > this.value.currentValue) {
      throw InvalidResourceChangeError.insufficient(
        resourceId,
        amount.amount,
        this.value.currentValue
      );
    }

    return ResourcePool.of(this.value.currentValue - amount.amount, this.value.maxValue);
  }

  /** The pool after restoring `amount`, at most up to its maximum. */
  restore(amount: ResourceAmount): ResourcePool {
    return ResourcePool.of(
      Math.min(this.value.maxValue, this.value.currentValue + amount.amount),
      this.value.maxValue
    );
  }

  /**
   * The pool holding exactly `value`, or `InvalidResourceChangeError` when it is not a whole number
   * between zero and the maximum.
   */
  setTo(value: number): ResourcePool {
    if (!Number.isInteger(value) || value < 0 || value > this.value.maxValue) {
      throw InvalidResourceChangeError.valueOutOfRange(this.value.maxValue);
    }

    return ResourcePool.of(value, this.value.maxValue);
  }

  /** The values in the order a resource change reports them. */
  toData(): ResourcePoolValues {
    return { currentValue: this.value.currentValue, maxValue: this.value.maxValue };
  }
}
