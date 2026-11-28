import { ValueObject } from '@storywarden/shared/domain';
import type { CheckClassification, RequestedClassification } from '../check.types';
import { InvalidCheckRequestError } from '../invalid-check-request.error';

/** How a resolution came out: success, success at a cost, or failure. */
export class CheckOutcome extends ValueObject<CheckClassification> {
  private constructor(classification: CheckClassification) {
    super(classification);
  }

  /**
   * The outcome of a total measured against its target. A success takes the classification the GM
   * asked for, if any; asking for success at a cost on a failure is refused.
   */
  static judged(passed: boolean, requested?: RequestedClassification): CheckOutcome {
    if (!passed) {
      if (requested === 'success_with_cost') {
        throw InvalidCheckRequestError.successWithCostOnFailure();
      }

      return new CheckOutcome('failure');
    }

    return new CheckOutcome(requested ?? 'success');
  }

  /** An automatic resolution succeeds, at a cost when the GM asks for one. */
  static automatic(requested?: RequestedClassification): CheckOutcome {
    return new CheckOutcome(requested ?? 'success');
  }

  get classification(): CheckClassification {
    return this.value;
  }
}
