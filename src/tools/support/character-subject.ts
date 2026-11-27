import type { RuntimeSubjectRef } from '#domains/actors/runtime-subject.js';

export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}
