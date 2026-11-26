import type { RuntimeSubjectEffectStateRow } from '../../db/repositories/runtime-subject-effect-repository.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';

export function normalizeSubject(input: { subject: RuntimeSubjectRef } | { characterId: string }) {
  if ('subject' in input) {
    return input.subject;
  }

  return {
    kind: 'character' as const,
    id: input.characterId
  };
}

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
