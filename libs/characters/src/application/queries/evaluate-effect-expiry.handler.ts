import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { EffectExpiryEvaluation } from '../../domain/runtime-subject-state.types';
import { ExpiryContext } from '../../domain/value-objects/expiry-context';
import { RuntimeSubjectScope } from '../runtime-subject-scope';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import { EvaluateEffectExpiryQuery } from './evaluate-effect-expiry.query';

/**
 * Evaluates the expiry of the subject's active effects, once the subject is in the session's
 * scope; it writes nothing.
 */
@QueryHandler(EvaluateEffectExpiryQuery)
export class EvaluateEffectExpiryHandler implements IQueryHandler<EvaluateEffectExpiryQuery> {
  constructor(
    private readonly scope: RuntimeSubjectScope,
    private readonly states: RuntimeSubjectStateRepository
  ) {}

  // The reads are synchronous: `promiseTry` turns their throw into the rejection the bus returns.
  execute({ session, request }: EvaluateEffectExpiryQuery): Promise<EffectExpiryEvaluation> {
    return promiseTry(() => {
      this.scope.require(session, request.subject);

      const context = ExpiryContext.parse(request.context);

      return this.states.load(request.subject).evaluateExpiry(context);
    });
  }
}
