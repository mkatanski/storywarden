import { Injectable } from '@nestjs/common';
import type { CampaignContext, PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { OwnedCollectionLegality } from './owned-collection-legality';
import { AdvancementGrantedPowers } from './advancement-granted-powers';
import { OwnedItemRepository } from '../ports/owned-item.repository';
import { PreparedPowerRepository } from '../ports/prepared-power.repository';
import type { CharactersCampaignContext } from '../characters-context.types';
import type {
  CharacterOwnerRef,
  GrantedPowerAccessView,
  OwnedItemInstance,
  OwnedItemLocation,
  PowerStateView,
  PreparedPowerState
} from '../../domain/owned-collection.types';

/** An item whose assignment became illegal, which reconciliation moved back to `carried`. */
export type IllegalItemAssignment = {
  itemInstanceId: string;
  fromLocation: Exclude<OwnedItemLocation, 'carried'>;
  assignmentKey?: string;
};

export type ReconcileCharacterCollectionsInput = {
  owner: RuntimeSubjectRef;
  grantedPowerRefs: PackScopedRef[];
  isItemAssignmentLegal: (item: OwnedItemInstance) => boolean;
  isPreparationLegal: (powerRef: PackScopedRef) => boolean;
};

export type CharacterCollectionsReconciliation = {
  illegalAssignments: IllegalItemAssignment[];
  removedPreparedPowers: PackScopedRef[];
};

function assertCharacterOwner(owner: RuntimeSubjectRef): asserts owner is CharacterOwnerRef {
  if (owner.kind !== 'character') {
    throw new Error('Owned runtime collections only support character owners');
  }
}

function hasPowerRef(refs: PackScopedRef[], powerRef: PackScopedRef) {
  return refs.some((candidate) => candidate.kind === powerRef.kind && candidate.id === powerRef.id);
}

function buildGrantedView(
  owner: CharacterOwnerRef,
  refs: PackScopedRef[]
): GrantedPowerAccessView[] {
  return refs.map((powerRef) => ({
    owner,
    powerRef,
    source: 'lookup'
  }));
}

/**
 * A character's owned items and prepared powers. Only characters own collections; every method
 * rejects any other owner. Moving an item and preparing a power are checked against the legality
 * lookup of the campaign's caller, and only granted powers can be prepared.
 */
@Injectable()
export class OwnedRuntimeCollectionsService {
  constructor(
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

  grantItem({
    owner,
    itemRef,
    quantity
  }: {
    owner: RuntimeSubjectRef;
    itemRef: PackScopedRef;
    quantity: number;
  }): OwnedItemInstance {
    assertCharacterOwner(owner);

    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new Error('Owned item quantity must be a positive integer');
    }

    return this.ownedItems.create({
      owner,
      itemRef,
      quantity,
      location: 'carried',
      moduleState: {}
    });
  }

  setItemLocation(
    campaign: CharactersCampaignContext,
    {
      itemInstanceId,
      location,
      assignmentKey
    }: {
      itemInstanceId: string;
      location: OwnedItemLocation;
      assignmentKey?: string;
    }
  ): OwnedItemInstance {
    const existing = this.ownedItems.get(itemInstanceId);

    if (!existing) {
      throw new Error(`Owned item not found: ${itemInstanceId}`);
    }

    assertCharacterOwner(existing.owner);
    this.legality.validateItemLocation(campaign, {
      owner: existing.owner,
      item: existing,
      location,
      ...(assignmentKey !== undefined ? { assignmentKey } : {})
    });

    const updated = this.ownedItems.updateLocation({
      id: itemInstanceId,
      location,
      assignmentKey
    });

    if (!updated) {
      throw new Error(`Owned item not found: ${itemInstanceId}`);
    }

    return updated;
  }

  listOwnedItems(owner: RuntimeSubjectRef): OwnedItemInstance[] {
    assertCharacterOwner(owner);
    return this.ownedItems.listByOwner(owner);
  }

  preparePower(
    campaign: CharactersCampaignContext,
    { owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }
  ): PreparedPowerState {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);

    if (!hasPowerRef(grantedPowerRefs, powerRef)) {
      throw new Error(`Power is not granted: ${powerRef.kind}:${powerRef.id}`);
    }

    this.legality.validatePreparedPower(campaign, {
      owner,
      powerRef,
      grantedPowerRefs,
      preparedPowerRefs: this.preparedPowers.listByOwner(owner).map((entry) => entry.powerRef)
    });

    return this.preparedPowers.create({
      owner,
      powerRef
    });
  }

  unpreparePower({ owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }): void {
    assertCharacterOwner(owner);
    this.preparedPowers.delete(owner, powerRef);
  }

  listPowerState(campaign: CampaignContext, owner: RuntimeSubjectRef): PowerStateView {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);

    return {
      granted: buildGrantedView(owner, grantedPowerRefs),
      prepared: this.preparedPowers.listByOwner(owner)
    };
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
  }: ReconcileCharacterCollectionsInput): CharacterCollectionsReconciliation {
    assertCharacterOwner(owner);
    const illegalAssignments: IllegalItemAssignment[] = [];
    const removedPreparedPowers: PackScopedRef[] = [];

    for (const item of this.ownedItems.listByOwner(owner)) {
      if (item.location === 'carried' || isItemAssignmentLegal(item)) {
        continue;
      }

      this.ownedItems.updateLocation({
        id: item.id,
        location: 'carried'
      });
      illegalAssignments.push({
        itemInstanceId: item.id,
        fromLocation: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      });
    }

    for (const prepared of this.preparedPowers.listByOwner(owner)) {
      if (
        hasPowerRef(grantedPowerRefs, prepared.powerRef) &&
        isPreparationLegal(prepared.powerRef)
      ) {
        continue;
      }

      this.preparedPowers.delete(owner, prepared.powerRef);
      removedPreparedPowers.push(prepared.powerRef);
    }

    return {
      illegalAssignments,
      removedPreparedPowers
    };
  }
}
