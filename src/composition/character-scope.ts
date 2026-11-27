import {
  isCharacterInScope,
  type CharacterRepository,
  type CharacterSummary,
  type ScopeCoordinates,
  type StoredRuntimeCharacter
} from '#domains/actors/index.js';

/**
 * Every character lookup the runtime makes, bound to one campaign and its pinned module version.
 * Characters from other campaigns, or pinned to another module version, are invisible.
 */
export interface CharacterScope {
  includes(
    character: StoredRuntimeCharacter | null | undefined
  ): character is StoredRuntimeCharacter;
  find(id: string): StoredRuntimeCharacter | null;
  /** Like `find`, but throws when the character is missing or out of scope. */
  require(id: string): StoredRuntimeCharacter;
  /** The scoped characters, in repository order. */
  list(): StoredRuntimeCharacter[];
  listSummaries(): CharacterSummary[];
  /** The summaries of the scoped player characters. */
  listPlayableSummaries(): CharacterSummary[];
}

export function createCharacterScope(
  input: ScopeCoordinates & { characters: CharacterRepository }
): CharacterScope {
  const { characters } = input;
  const scope: ScopeCoordinates = {
    campaignId: input.campaignId,
    systemModuleId: input.systemModuleId,
    systemModuleVersion: input.systemModuleVersion
  };

  const includes = (
    character: StoredRuntimeCharacter | null | undefined
  ): character is StoredRuntimeCharacter => isCharacterInScope(character, scope);

  const find = (id: string): StoredRuntimeCharacter | null => {
    const character = characters.get(id);

    return includes(character) ? character : null;
  };

  const listSummaries = () =>
    characters.listSummaries(scope.campaignId).filter((summary) => find(summary.id) !== null);

  const require = (id: string): StoredRuntimeCharacter => {
    const character = find(id);

    if (!character) {
      throw new Error(`Character not found: ${id}`);
    }

    return character;
  };

  const list = (): StoredRuntimeCharacter[] =>
    characters.listByCampaign(scope.campaignId).flatMap(({ id }) => {
      const character = find(id);

      return character ? [character] : [];
    });

  const listPlayableSummaries = () =>
    characters
      .listSummaries(scope.campaignId)
      .filter((summary) => find(summary.id)?.kind === 'player');

  return { includes, find, require, list, listSummaries, listPlayableSummaries };
}
