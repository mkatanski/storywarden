import { isCharacterInScope, type ScopeCoordinates } from '#domains/actors/characters/scope.js';
import type { Storage } from './storage.js';

type CharacterRepository = Storage['repos']['characters'];
type ScopedCharacter = NonNullable<ReturnType<CharacterRepository['get']>>;

/**
 * Every character lookup the runtime makes, bound to one campaign and its pinned module version.
 * Characters from other campaigns, or pinned to another module version, are invisible.
 */
export function createCharacterScope(
  input: ScopeCoordinates & { characters: CharacterRepository }
) {
  const { characters } = input;
  const scope: ScopeCoordinates = {
    campaignId: input.campaignId,
    systemModuleId: input.systemModuleId,
    systemModuleVersion: input.systemModuleVersion
  };

  const includes = (character: ScopedCharacter | null | undefined): character is ScopedCharacter =>
    isCharacterInScope(character, scope);

  const find = (id: string): ScopedCharacter | null => {
    const character = characters.get(id);

    return includes(character) ? character : null;
  };

  const listSummaries = () =>
    characters.listSummaries(scope.campaignId).filter((summary) => find(summary.id) !== null);

  const require = (id: string): ScopedCharacter => {
    const character = find(id);

    if (!character) {
      throw new Error(`Character not found: ${id}`);
    }

    return character;
  };

  const list = (): ScopedCharacter[] =>
    characters.listByCampaign(scope.campaignId).flatMap(({ id }) => {
      const character = find(id);

      return character ? [character] : [];
    });

  const listPlayableSummaries = () =>
    characters
      .listSummaries(scope.campaignId)
      .filter((summary) => find(summary.id)?.kind === 'player');

  // Arrow functions, so callers can pass members around (`listPlayableCharacters: scope.listPlayableSummaries`).
  return { includes, find, require, list, listSummaries, listPlayableSummaries };
}

export type CharacterScope = ReturnType<typeof createCharacterScope>;
