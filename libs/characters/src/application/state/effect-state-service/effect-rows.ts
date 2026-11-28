import type { RuntimeSubjectEffectStateRow } from '../../../infrastructure/persistence/sqlite-runtime-subject-effect.repository';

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
