import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CampaignContext, PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { InvalidOwnedCollectionChangeError } from '../../domain/invalid-owned-collection-change.error';
import type { OwnedCollection } from '../../domain/owned-collection';
import { OwnedItemNotFoundError } from '../../domain/owned-item-not-found.error';
import type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef,
  OwnedItemInstance,
  OwnedItemLocation,
  PowerStateView,
  PreparedPowerState
} from '../../domain/owned-collection.types';
import { ItemLocation } from '../../domain/value-objects/item-location';
import { OwnedCollectionRepository } from '../ports/owned-collection.repository';
import { OwnedItemRepository } from '../ports/owned-item.repository';
import { PreparedPowerRepository } from '../ports/prepared-power.repository';
import { AdvancementGrantedPowers } from './advancement-granted-powers';
import { OwnedCollectionLegality } from './owned-collection-legality';

export type ReconcileCharacterCollectionsInput = {
  owner: RuntimeSubjectRef;
  grantedPowerRefs: PackScopedRef[];
  isItemAssignmentLegal: (item: OwnedItemInstance) => boolean;
  isPreparationLegal: (powerRef: PackScopedRef) => boolean;
};

function assertCharacterOwner(owner: RuntimeSubjectRef): asserts owner is CharacterOwnerRef {
  if (owner.kind !== 'character') {
    throw InvalidOwnedCollectionChangeError.notACharacter();
  }
}

/**
 * Changes a character's `OwnedCollection` inside the caller's transaction (the owned item and power
 * commands, a new character's seeding and a sheet reload): each change loads the collection, runs
 * the aggregate's rule, saves it and hands it back with the stored rows, and the caller publishes
 * its events once the transaction committed. Only characters own collections; every method refuses
 * any other owner. An item move and a power preparation are checked against the legality lookup of
 * the campaign's pinned module. It also reads the collections for the queries.
 */
@Injectable()
export class OwnedCollections {
  constructor(
    private readonly collections: OwnedCollectionRepository,
    private readonly ownedItems: OwnedItemRepository,
    private readonly preparedPowers: PreparedPowerRepository,
    private readonly grantedPowers: AdvancementGrantedPowers,
    private readonly legality: OwnedCollectionLegality
  ) {}

  getOwnedItem(itemInstanceId: string): OwnedItemInstance | null {
    return this.ownedItems.get(itemInstanceId);
  }

  listGrantedPowerRefs(campaign: CampaignContext, owner: RuntimeSubjectRef): PackScopedRef[] {
    assertCharacterOwner(owner);
    return this.grantedPowers.listGrantedPowerRefs(campaign, owner);
  }

  listOwnedItems(owner: RuntimeSubjectRef): OwnedItemInstance[] {
    assertCharacterOwner(owner);
    return this.ownedItems.listByOwner(owner);
  }

  listPowerState(campaign: CampaignContext, owner: RuntimeSubjectRef): PowerStateView {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);

    return {
      granted: grantedPowerRefs.map((powerRef) => ({ owner, powerRef, source: 'lookup' })),
      prepared: this.preparedPowers.listByOwner(owner)
    };
  }

  /** Grants `quantity` of `itemRef` to the owner as a new carried item instance. */
  grantItem(input: { owner: RuntimeSubjectRef; itemRef: PackScopedRef; quantity: number }): {
    item: OwnedItemInstance;
    collection: OwnedCollection;
  } {
    const { owner } = input;
    assertCharacterOwner(owner);

    const collection = this.collections.load(owner);
    const itemInstanceId = randomUUID();

    collection.grantItem(itemInstanceId, input.itemRef, input.quantity);
    this.collections.save(collection);
    return { item: this.storedItem(itemInstanceId), collection };
  }

  /**
   * Moves the item, once the legality lookup allows it, and hands back its row before and after.
   */
  setItemLocation(
    campaign: CampaignContext,
    input: { itemInstanceId: string; location: OwnedItemLocation; assignmentKey?: string }
  ): { before: OwnedItemInstance; item: OwnedItemInstance; collection: OwnedCollection } {
    const { itemInstanceId, location, assignmentKey } = input;
    const before = this.ownedItems.get(itemInstanceId);

    if (!before) {
      throw new OwnedItemNotFoundError(itemInstanceId);
    }

    const { owner } = before;
    assertCharacterOwner(owner);

    const collection = this.collections.load(owner);

    collection.moveItem(itemInstanceId, ItemLocation.of(location, assignmentKey), () => {
      this.legality.validateItemLocation(campaign, {
        owner,
        item: before,
        location,
        ...(assignmentKey !== undefined ? { assignmentKey } : {})
      });
    });
    this.collections.save(collection);
    return { before, item: this.storedItem(itemInstanceId), collection };
  }

  /** Prepares a granted power, once the legality lookup allows it. */
  preparePower(
    campaign: CampaignContext,
    { owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }
  ): { prepared: PreparedPowerState; collection: OwnedCollection } {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);
    const collection = this.collections.load(owner);

    collection.preparePower(powerRef, grantedPowerRefs, (preparedPowerRefs) => {
      this.legality.validatePreparedPower(campaign, {
        owner,
        powerRef,
        grantedPowerRefs,
        preparedPowerRefs
      });
    });
    this.collections.save(collection);

    const prepared = this.preparedPowers.get(owner, powerRef);

    if (!prepared) {
      throw new Error(
        `Prepared power not found after create: ${owner.kind}:${owner.id}:${powerRef.kind}:${powerRef.id}`
      );
    }

    return { prepared, collection };
  }

  unpreparePower({ owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }): {
    collection: OwnedCollection;
  } {
    assertCharacterOwner(owner);
    const collection = this.collections.load(owner);

    collection.unpreparePower(powerRef);
    this.collections.save(collection);
    return { collection };
  }

  /**
   * Moves every item whose assignment is no longer legal back to `carried`, and unprepares every
   * power that is no longer granted or no longer legal to prepare.
   */
  reconcileCharacterCollections({
    owner,
    grantedPowerRefs,
    isItemAssignmentLegal,
    isPreparationLegal
  }: ReconcileCharacterCollectionsInput): {
    reconciliation: CharacterCollectionsReconciliation;
    collection: OwnedCollection;
  } {
    assertCharacterOwner(owner);
    // The legality lookup judges the stored rows, as it always did.
    const stored = new Map(this.ownedItems.listByOwner(owner).map((item) => [item.id, item]));
    const collection = this.collections.load(owner);
    const reconciliation = collection.reconcile({
      grantedPowerRefs,
      isItemAssignmentLegal: (item) => {
        const row = stored.get(item.id);

        return row ? isItemAssignmentLegal(row) : true;
      },
      isPreparationLegal
    });

    this.collections.save(collection);
    return { reconciliation, collection };
  }

  /** The item's stored row, read back after a write. */
  private storedItem(itemInstanceId: string): OwnedItemInstance {
    const item = this.ownedItems.get(itemInstanceId);

    if (!item) {
      throw new OwnedItemNotFoundError(itemInstanceId);
    }

    return item;
  }
}
