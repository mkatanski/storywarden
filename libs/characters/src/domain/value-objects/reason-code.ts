import { ValueObject } from '@storywarden/shared/domain';
import { InvalidReasonCodeError } from '../invalid-reason-code.error';

/**
 * Why a resource or effect changed, as the event log records it: a non-empty code, trimmed.
 */
export class ReasonCode extends ValueObject<string> {
  private constructor(value: string) {
    super(value);
  }

  /** The trimmed code, or `InvalidReasonCodeError` when `input` is not a non-blank string. */
  static of(input: unknown): ReasonCode {
    if (typeof input !== 'string' || input.trim().length === 0) {
      throw new InvalidReasonCodeError();
    }

    return new ReasonCode(input.trim());
  }

  get code(): string {
    return this.value;
  }
}
