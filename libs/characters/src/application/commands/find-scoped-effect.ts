import type { CampaignContext } from '@storywarden/shared/domain';
import { EffectNotFoundError } from '../../domain/effect-not-found.error';
import type { RuntimeSubjectEffectStateRow } from '../../domain/runtime-subject-state.types';
import type { CharacterScope } from '../characters/character-scope';
import type { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { assertScopedSubject } from '../runtime-subjects';

/**
 * The stored effect with the id, active or ended, once its subject is in the campaign's scope;
 * `EffectNotFoundError` when no effect was ever applied under the id.
 */
export function findScopedEffect(
  effects: RuntimeSubjectEffectRepository,
  scope: CharacterScope,
  campaign: CampaignContext,
  effectStateId: string
): RuntimeSubjectEffectStateRow {
  const effect = effects.get(effectStateId);

  if (!effect) {
    throw EffectNotFoundError.stored(effectStateId);
  }

  assertScopedSubject(scope, campaign, effect.subject);
  return effect;
}
