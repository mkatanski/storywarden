import type { RuntimeSubjectRef } from '#domains/actors/index.js';

export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}
