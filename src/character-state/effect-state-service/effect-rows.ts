import type { RuntimeSubjectEffectStateRow } from '../../db/repositories/runtime-subject-effect-repository.js';

export function nowIso() {
  return new Date().toISOString();
}

export function assertActiveEffect(
  effect: RuntimeSubjectEffectStateRow | null,
  effectStateId: string
) {
  if (!effect || effect.status !== 'active') {
    throw new Error(`Active effect not found: ${effectStateId}`);
  }

  return effect;
}
