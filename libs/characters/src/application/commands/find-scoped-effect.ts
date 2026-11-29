import type { SessionContext } from '@storywarden/shared/domain';
import { EffectNotFoundError } from '../../domain/effect-not-found.error';
import type { RuntimeSubjectEffectStateRow } from '../../domain/runtime-subject-state.types';
import type { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import type { RuntimeSubjectScope } from '../runtime-subject-scope';

/**
 * The stored effect with the id, active or ended, when its subject is in the session's scope;
 * `EffectNotFoundError` when no effect was ever applied under the id, or its subject is out of
 * scope, so an effect of another campaign or session reads as a missing one and names no subject.
 */
export function findScopedEffect(
  effects: RuntimeSubjectEffectRepository,
  scope: Pick<RuntimeSubjectScope, 'includes'>,
  session: SessionContext,
  effectStateId: string
): RuntimeSubjectEffectStateRow {
  const effect = effects.get(effectStateId);

  if (!effect || !scope.includes(session, effect.subject)) {
    throw EffectNotFoundError.stored(effectStateId);
  }

  return effect;
}
