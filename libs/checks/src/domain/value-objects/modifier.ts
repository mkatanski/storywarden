import { ValueObject } from '@storywarden/shared/domain';
import type { CheckModifier } from '../check.types';
import { UnresolvedTermError, type UnresolvedTermReading } from '../unresolved-term.error';

/**
 * One labelled number that a check adds to its roll or passive value: a constant of the profile,
 * or a number read from a sheet. Its value must be a number.
 */
export class Modifier extends ValueObject<CheckModifier> {
  private constructor(value: CheckModifier) {
    super(value);
  }

  /**
   * The modifier a term gives, or `UnresolvedTermError` when `value` is not a number; `reading`,
   * where a term read its value from a sheet, goes into that error.
   */
  static of(
    label: string,
    value: unknown,
    source: CheckModifier['source'],
    reading?: UnresolvedTermReading
  ): Modifier {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new UnresolvedTermError(label, reading);
    }

    return new Modifier({ label, value, source });
  }

  /** The sum of `modifiers`, added in order. */
  static total(modifiers: readonly Modifier[]): number {
    return modifiers.reduce((sum, modifier) => sum + modifier.amount, 0);
  }

  get amount(): number {
    return this.value.value;
  }

  /** The modifier as a result lists it. */
  toData(): CheckModifier {
    const { label, value, source } = this.value;

    return { label, value, source };
  }
}
