import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { CharacterNotFoundError } from '../../domain/character-not-found.error';
import {
  NO_OWNED_COLLECTION_RULES,
  type OwnedCollectionRules
} from '../../domain/owned-collection-rules';
import type { CharacterOwnerRef } from '../../domain/owned-collection.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';

/**
 * The rules of a campaign's pinned module for one character's owned items and prepared powers:
 * the ones the module's advancement provider sets for the character's sheet, read through the
 * lookup the provider builds from the module's compendium. A module without a provider, or whose
 * provider sets none, has none: every change the collection itself allows is legal.
 */
@Injectable()
export class CharacterCollectionRules {
  constructor(
    private readonly characters: CharacterRepository,
    private readonly derivedState: AdvancementDerivedStateService,
    private readonly rulesLookups: CharacterRulesLookups
  ) {}

  /** The rules for the character's stored sheet. */
  of(campaign: CampaignContext, owner: CharacterOwnerRef): OwnedCollectionRules {
    if (!this.derivedState.isEnabled(campaign)) {
      return NO_OWNED_COLLECTION_RULES;
    }

    const stored = this.characters.get(owner.id);

    if (!stored || stored.campaignId !== campaign.campaignId) {
      throw new CharacterNotFoundError(owner.id);
    }

    return this.forSheet(campaign, { characterId: owner.id, moduleSheet: stored.moduleSheet });
  }

  /** The rules for `moduleSheet`, such as the sheet a reload just read. */
  forSheet(
    campaign: CampaignContext,
    input: { characterId: string; moduleSheet: Record<string, unknown> }
  ): OwnedCollectionRules {
    if (!this.derivedState.isEnabled(campaign)) {
      return NO_OWNED_COLLECTION_RULES;
    }

    return (
      this.derivedState.ownedCollectionRules(campaign, {
        ...input,
        lookup: this.rulesLookups.advancementDerivedStateLookup(campaign.system)
      }) ?? NO_OWNED_COLLECTION_RULES
    );
  }
}
