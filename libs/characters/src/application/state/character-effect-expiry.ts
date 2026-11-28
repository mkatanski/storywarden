import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { EffectNotFoundError } from '../../domain/effect-not-found.error';
import { RuntimeStateDefinitions } from '../../domain/runtime-state-definitions';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type {
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult
} from '../../domain/runtime-subject-state.types';
import { ExpiryContext } from '../../domain/value-objects/expiry-context';
import { ExpiryTargets } from '../../domain/value-objects/expiry-targets';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { RuntimeSubject } from '../../domain/value-objects/runtime-subject';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';

/** An expiry's result, and the states it saved, whose events the caller commits. */
export type EffectExpiry = { result: ExpireEffectsResult; states: RuntimeSubjectState[] };

/**
 * Effect expiry against the effect definitions of the campaign's pinned module. Combat calls it
 * inside its own transaction as time or rounds pass, and there only characters' effects count down
 * and expire: an encounter entity's effects stay until it is removed. The expire command runs the
 * same expiry and commits its events.
 */
@Injectable()
export class CharacterEffectExpiry {
  constructor(
    private readonly effects: RuntimeSubjectEffectRepository,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly systems: CharactersSystemSource
  ) {}

  /** The character's expiring effects and duration updates; nothing for any other subject. */
  evaluateEffectExpiry({ subject, context }: EvaluateEffectExpiryInput): EffectExpiryEvaluation {
    if (subject.kind !== 'character') {
      return { expiringEffectIds: [], durationUpdates: [] };
    }

    const expiryContext = ExpiryContext.parse(context);

    return this.states.load(subject).evaluateExpiry(expiryContext);
  }

  /**
   * Checks every target first, then writes the duration updates and the expiries. The states'
   * events are not published: the caller's transaction is still open.
   */
  expireEffects(campaign: CampaignContext, input: ExpireEffectsInput): ExpireEffectsResult {
    return this.expire(campaign, input).result;
  }

  /**
   * Like `expireEffects`, and hands back the saved states. The targets may belong to several
   * subjects; each subject's state saves its writes together, in the order the expiry first names
   * the subject.
   */
  expire(
    campaign: CampaignContext,
    { effectStateIds, durationUpdates, reasonCode }: ExpireEffectsInput
  ): EffectExpiry {
    const reason = ReasonCode.of(reasonCode);
    const endedAt = new Date().toISOString();
    const targets = ExpiryTargets.of({ effectStateIds, durationUpdates });
    const definitions = RuntimeStateDefinitions.of(this.systems.get(campaign.system));
    const statesBySubject = new Map<string, RuntimeSubjectState>();
    const stateOf = (effectStateId: string): RuntimeSubjectState => {
      const effect = this.effects.get(effectStateId);

      if (!effect || effect.status !== 'active') {
        throw EffectNotFoundError.active(effectStateId);
      }

      const key = RuntimeSubject.of(effect.subject).key;
      const state = statesBySubject.get(key) ?? this.states.load(effect.subject);

      statesBySubject.set(key, state);
      return state;
    };
    const expiring = targets.effectStateIds.map(
      (effectStateId) => [effectStateId, stateOf(effectStateId)] as const
    );

    for (const { effectStateId, duration } of targets.durationUpdates) {
      const state = stateOf(effectStateId);
      const definition = definitions.effect(state.activeEffect(effectStateId).effectId);

      state.countDownEffect(effectStateId, definition, duration, reason);
    }

    for (const [effectStateId, state] of expiring) {
      state.expireEffect(effectStateId, endedAt, reason);
    }

    const states = [...statesBySubject.values()];

    for (const state of states) {
      this.states.save(state);
    }

    return {
      result: {
        expiredEffectIds: [...targets.effectStateIds],
        durationUpdates: targets.durationUpdates.map(({ effectStateId, duration }) => ({
          effectStateId,
          duration: duration.toData()
        })),
        reasonCode: reason.code
      },
      states
    };
  }
}
