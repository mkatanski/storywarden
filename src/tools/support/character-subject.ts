import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';

export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}

/**
 * Services set `characterId` on results for character subjects but type it as optional. Character
 * tools know the id from their input, so they state it; an existing key keeps its position.
 */
export function withCharacterId<T extends { characterId?: string }>(
  value: T,
  characterId: string
): T & { characterId: string } {
  return { ...value, characterId };
}
