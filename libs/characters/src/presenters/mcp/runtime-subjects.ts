import type { CharacterScope } from '../../application/characters/character-scope';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';

// The runtime subjects the tools act on, and the checks that keep them inside the campaign. A
// character must be in the campaign's character scope (`CharacterScope.require`, which throws
// `Character not found: <id>` otherwise). The runtime-state, effect, recovery, owned item and power
// tools share these checks.

/** The runtime subject of one character. */
export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}

/** Checks a character subject against the character scope; any other subject passes through. */
export function assertScopedSubject(
  characterScope: Pick<CharacterScope, 'require'>,
  subject: RuntimeSubjectRef
): RuntimeSubjectRef {
  if (subject.kind === 'character') {
    characterScope.require(subject.id);
  }

  return subject;
}

/** Checks the owner of an owned runtime collection: only a character in scope may own one. */
export function assertScopedCollectionOwner(
  characterScope: Pick<CharacterScope, 'require'>,
  owner: RuntimeSubjectRef
): RuntimeSubjectRef {
  if (owner.kind !== 'character') {
    throw new Error('Owned runtime collections only support character owners');
  }

  characterScope.require(owner.id);

  return owner;
}
