import { Injectable } from '@nestjs/common';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { CharacterScope } from '../characters/character-scope';
import type { CharactersCampaignContext } from '../characters-context.types';
import type {
  CharacterOwnerRef,
  OwnedItemInstance,
  OwnedItemLocation
} from '../../domain/owned-collection.types';

export type ItemLocationChange = {
  owner: CharacterOwnerRef;
  item: OwnedItemInstance;
  location: OwnedItemLocation;
  assignmentKey?: string;
};

export type PowerPreparation = {
  owner: CharacterOwnerRef;
  powerRef: PackScopedRef;
  grantedPowerRefs: PackScopedRef[];
  preparedPowerRefs: PackScopedRef[];
};

/**
 * Checks item moves and power preparations against the legality lookup the campaign's caller
 * supplies, for a character in the campaign's scope. Without a lookup, or for a rule the lookup
 * does not have, everything is legal, and then the character is not looked up at all.
 */
@Injectable()
export class OwnedCollectionLegality {
  constructor(private readonly characters: CharacterScope) {}

  /** Throws when the item may not move to the location (and assignment key). */
  validateItemLocation(
    campaign: CharactersCampaignContext,
    { owner, item, location, assignmentKey }: ItemLocationChange
  ): void {
    const lookup = campaign.ownedRuntimeCollectionsLookup;

    if (!lookup?.isItemAssignmentLegal) {
      return;
    }

    const character = this.characters.require(campaign, owner.id);
    const nextItem = {
      ...item,
      location,
      ...(location === 'carried'
        ? { assignmentKey: undefined }
        : assignmentKey !== undefined
          ? { assignmentKey }
          : {})
    };

    if (!lookup.isItemAssignmentLegal({ character, item: nextItem })) {
      throw new Error(
        `Illegal item assignment for ${item.itemRef.kind}:${item.itemRef.id} at ${location}`
      );
    }
  }

  /** Throws when the character may not prepare the power. */
  validatePreparedPower(
    campaign: CharactersCampaignContext,
    { owner, powerRef, grantedPowerRefs, preparedPowerRefs }: PowerPreparation
  ): void {
    const lookup = campaign.ownedRuntimeCollectionsLookup;

    if (!lookup?.isPreparationLegal) {
      return;
    }

    const character = this.characters.require(campaign, owner.id);

    if (!lookup.isPreparationLegal({ character, powerRef, grantedPowerRefs, preparedPowerRefs })) {
      throw new Error(`Illegal power preparation: ${powerRef.kind}:${powerRef.id}`);
    }
  }
}
