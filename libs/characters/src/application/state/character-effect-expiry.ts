import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { EffectStateService } from './effect-state.service';
import type {
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult
} from './effect-state-service/types';

/**
 * Effect expiry as combat progression applies it: when time or rounds pass, only characters'
 * effects count down and expire. An encounter entity's effects stay until it is removed.
 */
@Injectable()
export class CharacterEffectExpiry {
  constructor(private readonly effects: EffectStateService) {}

  /** The character's expiring effects and duration updates; nothing for any other subject. */
  evaluateEffectExpiry(input: EvaluateEffectExpiryInput): EffectExpiryEvaluation {
    if (input.subject.kind !== 'character') {
      return { expiringEffectIds: [], durationUpdates: [] };
    }

    return this.effects.evaluateEffectExpiry(input);
  }

  expireEffects(campaign: CampaignContext, input: ExpireEffectsInput): ExpireEffectsResult {
    return this.effects.expireEffects(campaign, input);
  }
}
