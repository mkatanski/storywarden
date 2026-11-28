import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterNotFoundError } from '../../domain/character-not-found.error';
import { isCharacterInScope, type ScopeCoordinates } from '../../domain/scope-coordinates';
import type { CharacterSummary, StoredRuntimeCharacter } from '../../domain/character.types';

function scopeOf(campaign: CampaignContext): ScopeCoordinates {
  return {
    campaignId: campaign.campaignId,
    systemModuleId: campaign.system.systemModuleId,
    systemModuleVersion: campaign.system.systemModuleVersion
  };
}

/**
 * Every character lookup the runtime makes, in one campaign and its pinned module version.
 * Characters from other campaigns, or pinned to another module version, are invisible.
 */
@Injectable()
export class CharacterScope {
  constructor(private readonly characters: CharacterRepository) {}

  includes(
    campaign: CampaignContext,
    character: StoredRuntimeCharacter | null | undefined
  ): character is StoredRuntimeCharacter {
    return isCharacterInScope(character, scopeOf(campaign));
  }

  find(campaign: CampaignContext, id: string): StoredRuntimeCharacter | null {
    const character = this.characters.get(id);

    return this.includes(campaign, character) ? character : null;
  }

  /** Like `find`, but throws when the character is missing or out of scope. */
  require(campaign: CampaignContext, id: string): StoredRuntimeCharacter {
    const character = this.find(campaign, id);

    if (!character) {
      throw new CharacterNotFoundError(id);
    }

    return character;
  }

  /** The scoped characters, in repository order. */
  list(campaign: CampaignContext): StoredRuntimeCharacter[] {
    return this.characters.listByCampaign(campaign.campaignId).flatMap(({ id }) => {
      const character = this.find(campaign, id);

      return character ? [character] : [];
    });
  }

  listSummaries(campaign: CampaignContext): CharacterSummary[] {
    return this.characters
      .listSummaries(campaign.campaignId)
      .filter((summary) => this.find(campaign, summary.id) !== null);
  }

  /** The summaries of the scoped player characters. */
  listPlayableSummaries(campaign: CampaignContext): CharacterSummary[] {
    return this.characters
      .listSummaries(campaign.campaignId)
      .filter((summary) => this.find(campaign, summary.id)?.kind === 'player');
  }
}
