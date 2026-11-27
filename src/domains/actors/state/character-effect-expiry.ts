import type { EffectStateService } from './effect-state-service.js';
import type {
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult
} from './effect-state-service/types.js';

/**
 * Effect expiry as cadence progression applies it: when time or rounds pass, only characters'
 * effects count down and expire. An encounter entity's effects stay until it is removed.
 */
export class CharacterEffectExpiry {
  constructor(
    private readonly effects: Pick<EffectStateService, 'evaluateEffectExpiry' | 'expireEffects'>
  ) {}

  /** The character's expiring effects and duration updates; nothing for any other subject. */
  evaluateEffectExpiry(input: EvaluateEffectExpiryInput): EffectExpiryEvaluation {
    if (input.subject.kind !== 'character') {
      return { expiringEffectIds: [], durationUpdates: [] };
    }

    return this.effects.evaluateEffectExpiry(input);
  }

  expireEffects(input: ExpireEffectsInput): ExpireEffectsResult {
    return this.effects.expireEffects(input);
  }
}
