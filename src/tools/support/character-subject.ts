import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';

export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}
