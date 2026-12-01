import type { AppliedEffect } from '../applied-effect';
import type { EffectExpiryEvaluation } from '../runtime-subject-state.types';
import type { ExpiryContext } from '../value-objects/expiry-context';

/**
 * Which of the active effects passing `context` ends, and the durations the others count down to,
 * in application order; `RuntimeSubjectState.evaluateExpiry` answers with it. It changes nothing.
 */
export function evaluateEffectExpiry(
  activeEffects: readonly AppliedEffect[],
  context: ExpiryContext
): EffectExpiryEvaluation {
  const evaluation: EffectExpiryEvaluation = { expiringEffectIds: [], durationUpdates: [] };

  for (const effect of activeEffects) {
    const countdown = effect.duration().countDown(context);

    if (countdown.outcome === 'expired') {
      evaluation.expiringEffectIds.push(effect.id);
    } else if (countdown.outcome === 'counted_down') {
      evaluation.durationUpdates.push({
        effectStateId: effect.id,
        duration: countdown.duration.toData()
      });
    }
  }

  return evaluation;
}
