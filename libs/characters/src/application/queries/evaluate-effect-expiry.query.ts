import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput
} from '../../domain/runtime-subject-state.types';

/**
 * Which active effects of a subject in the session's campaign a progression context ends, and the
 * durations the others count down to.
 */
export class EvaluateEffectExpiryQuery extends Query<EffectExpiryEvaluation> {
  constructor(
    readonly session: SessionContext,
    readonly request: EvaluateEffectExpiryInput
  ) {
    super();
  }
}
