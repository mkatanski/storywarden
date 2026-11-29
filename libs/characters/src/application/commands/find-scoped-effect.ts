import type { SessionContext } from '@storywarden/shared/domain';
import { EffectNotFoundError } from '../../domain/effect-not-found.error';
import type { RuntimeSubjectEffectStateRow } from '../../domain/runtime-subject-state.types';
import type { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import type { RuntimeSubjectScope } from '../runtime-subject-scope';

/**
 * The stored effect with the id, active or ended, once its subject is in the session's scope;
 * `EffectNotFoundError` when no effect was ever applied under the id.
 */
export function findScopedEffect(
  effects: RuntimeSubjectEffectRepository,
  scope: Pick<RuntimeSubjectScope, 'require'>,
  session: SessionContext,
  effectStateId: string
): RuntimeSubjectEffectStateRow {
  const effect = effects.get(effectStateId);

  if (!effect) {
    throw EffectNotFoundError.stored(effectStateId);
  }

  scope.require(session, effect.subject);
  return effect;
}
