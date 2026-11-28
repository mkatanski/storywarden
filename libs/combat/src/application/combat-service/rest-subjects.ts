import type { CharacterSubject } from '../../domain/progression-record.types';

// Drops repeated characters so a rest applies its recoveries once per character.
export function uniqueCharacterSubjects(subjects: readonly CharacterSubject[]): CharacterSubject[] {
  const unique = new Map<string, CharacterSubject>();

  for (const subject of subjects) {
    if (!unique.has(subject.id)) {
      unique.set(subject.id, { kind: 'character', id: subject.id });
    }
  }

  return [...unique.values()];
}
