import type {
  CharacterRepository,
  StoredRuntimeCharacter
} from '../../infrastructure/persistence/sqlite-character.repository';
import { isCharacterInScope, type ScopeCoordinates } from '../../domain/scope-coordinates';
import type { CharacterSummary } from '../../domain/character.types';

/**
 * Every character lookup the runtime makes, bound to one campaign and its pinned module version.
 * Characters from other campaigns, or pinned to another module version, are invisible.
 */
export class CharacterScope {
  private readonly scope: ScopeCoordinates;

  constructor(
    private readonly characters: Pick<
      CharacterRepository,
      'get' | 'listByCampaign' | 'listSummaries'
    >,
    scope: ScopeCoordinates
  ) {
    this.scope = {
      campaignId: scope.campaignId,
      systemModuleId: scope.systemModuleId,
      systemModuleVersion: scope.systemModuleVersion
    };
  }

  includes(
    character: StoredRuntimeCharacter | null | undefined
  ): character is StoredRuntimeCharacter {
    return isCharacterInScope(character, this.scope);
  }

  find(id: string): StoredRuntimeCharacter | null {
    const character = this.characters.get(id);

    return this.includes(character) ? character : null;
  }

  /** Like `find`, but throws when the character is missing or out of scope. */
  require(id: string): StoredRuntimeCharacter {
    const character = this.find(id);

    if (!character) {
      throw new Error(`Character not found: ${id}`);
    }

    return character;
  }

  /** The scoped characters, in repository order. */
  list(): StoredRuntimeCharacter[] {
    return this.characters.listByCampaign(this.scope.campaignId).flatMap(({ id }) => {
      const character = this.find(id);

      return character ? [character] : [];
    });
  }

  listSummaries(): CharacterSummary[] {
    return this.characters
      .listSummaries(this.scope.campaignId)
      .filter((summary) => this.find(summary.id) !== null);
  }

  /** The summaries of the scoped player characters. */
  listPlayableSummaries(): CharacterSummary[] {
    return this.characters
      .listSummaries(this.scope.campaignId)
      .filter((summary) => this.find(summary.id)?.kind === 'player');
  }
}
