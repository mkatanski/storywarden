import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterScope } from '../characters/character-scope';
import type { OwnedRuntimeCollectionsLookup } from '../ports/characters.ports';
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
 * Checks item moves and power preparations against the system's legality lookup, for a character
 * in the campaign's scope. A rule the lookup does not have allows everything, and then the
 * character is not looked up at all.
 */
export class OwnedCollectionLegality {
  constructor(
    private readonly characters: Pick<CharacterScope, 'require'>,
    private readonly lookup: OwnedRuntimeCollectionsLookup
  ) {}

  /** Throws when the item may not move to the location (and assignment key). */
  validateItemLocation({ owner, item, location, assignmentKey }: ItemLocationChange): void {
    if (!this.lookup.isItemAssignmentLegal) {
      return;
    }

    const character = this.characters.require(owner.id);
    const nextItem = {
      ...item,
      location,
      ...(location === 'carried'
        ? { assignmentKey: undefined }
        : assignmentKey !== undefined
          ? { assignmentKey }
          : {})
    };

    if (!this.lookup.isItemAssignmentLegal({ character, item: nextItem })) {
      throw new Error(
        `Illegal item assignment for ${item.itemRef.kind}:${item.itemRef.id} at ${location}`
      );
    }
  }

  /** Throws when the character may not prepare the power. */
  validatePreparedPower({
    owner,
    powerRef,
    grantedPowerRefs,
    preparedPowerRefs
  }: PowerPreparation): void {
    if (!this.lookup.isPreparationLegal) {
      return;
    }

    const character = this.characters.require(owner.id);

    if (
      !this.lookup.isPreparationLegal({ character, powerRef, grantedPowerRefs, preparedPowerRefs })
    ) {
      throw new Error(`Illegal power preparation: ${powerRef.kind}:${powerRef.id}`);
    }
  }
}
