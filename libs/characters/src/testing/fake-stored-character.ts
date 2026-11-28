import type { ScopeCoordinates } from '../domain/scope-coordinates';
import type { StoredRuntimeCharacter } from '../infrastructure/persistence/sqlite-character.repository';

/**
 * A stored character for fakes of `characters.get` and `characterScope.require`, which return what
 * `CharacterRepository.get` returns. Only the id and the scope coordinates vary; the sheets are
 * empty.
 */
export function fakeStoredCharacter(
  character: ScopeCoordinates & { id: string }
): StoredRuntimeCharacter {
  return {
    ...character,
    kind: 'player',
    sheetVersion: 1,
    sourceLibraryId: undefined,
    moduleSheetJson: '{}',
    derivedCacheJson: '{}',
    moduleSheet: {},
    derivedCache: {}
  };
}
