import type { PackScopedRef } from '@storywarden/rules';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { OwnedCollectionLegality } from './owned-collection-legality';
import type { AdvancementGrantedPowers } from './advancement-granted-powers';
import type { OwnedItemRepository } from '../../infrastructure/persistence/sqlite-owned-item.repository';
import type { PreparedPowerRepository } from '../../infrastructure/persistence/sqlite-prepared-power.repository';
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

/**
 * What `OwnedRuntimeCollectionsService` needs: the two repositories, the powers a character is
 * granted, and the system's optional legality rules for item locations and power preparation.
 */
export type OwnedRuntimeCollectionsServiceDeps = {
  ownedItems: OwnedItemRepository;
  preparedPowers: PreparedPowerRepository;
  grantedPowers: Pick<AdvancementGrantedPowers, 'listGrantedPowerRefs'>;
  legality?: Pick<OwnedCollectionLegality, 'validateItemLocation' | 'validatePreparedPower'>;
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
 * rejects any other owner.
 */
export class OwnedRuntimeCollectionsService {
  constructor(private readonly deps: OwnedRuntimeCollectionsServiceDeps) {}

  getOwnedItem(itemInstanceId: string): OwnedItemInstance | null {
    return this.deps.ownedItems.get(itemInstanceId);
  }

  listGrantedPowerRefs(owner: RuntimeSubjectRef): PackScopedRef[] {
    assertCharacterOwner(owner);
    return this.deps.grantedPowers.listGrantedPowerRefs(owner);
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

    return this.deps.ownedItems.create({
      owner,
      itemRef,
      quantity,
      location: 'carried',
      moduleState: {}
    });
  }

  setItemLocation({
    itemInstanceId,
    location,
    assignmentKey
  }: {
    itemInstanceId: string;
    location: OwnedItemLocation;
    assignmentKey?: string;
  }): OwnedItemInstance {
    const existing = this.deps.ownedItems.get(itemInstanceId);

    if (!existing) {
      throw new Error(`Owned item not found: ${itemInstanceId}`);
    }

    assertCharacterOwner(existing.owner);
    this.deps.legality?.validateItemLocation({
      owner: existing.owner,
      item: existing,
      location,
      ...(assignmentKey !== undefined ? { assignmentKey } : {})
    });

    const updated = this.deps.ownedItems.updateLocation({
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
    return this.deps.ownedItems.listByOwner(owner);
  }

  preparePower({
    owner,
    powerRef
  }: {
    owner: RuntimeSubjectRef;
    powerRef: PackScopedRef;
  }): PreparedPowerState {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.deps.grantedPowers.listGrantedPowerRefs(owner);

    if (!hasPowerRef(grantedPowerRefs, powerRef)) {
      throw new Error(`Power is not granted: ${powerRef.kind}:${powerRef.id}`);
    }

    this.deps.legality?.validatePreparedPower({
      owner,
      powerRef,
      grantedPowerRefs,
      preparedPowerRefs: this.deps.preparedPowers.listByOwner(owner).map((entry) => entry.powerRef)
    });

    return this.deps.preparedPowers.create({
      owner,
      powerRef
    });
  }

  unpreparePower({ owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }): void {
    assertCharacterOwner(owner);
    this.deps.preparedPowers.delete(owner, powerRef);
  }

  listPowerState(owner: RuntimeSubjectRef): PowerStateView {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.deps.grantedPowers.listGrantedPowerRefs(owner);

    return {
      granted: buildGrantedView(owner, grantedPowerRefs),
      prepared: this.deps.preparedPowers.listByOwner(owner)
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

    for (const item of this.deps.ownedItems.listByOwner(owner)) {
      if (item.location === 'carried' || isItemAssignmentLegal(item)) {
        continue;
      }

      this.deps.ownedItems.updateLocation({
        id: item.id,
        location: 'carried'
      });
      illegalAssignments.push({
        itemInstanceId: item.id,
        fromLocation: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      });
    }

    for (const prepared of this.deps.preparedPowers.listByOwner(owner)) {
      if (
        hasPowerRef(grantedPowerRefs, prepared.powerRef) &&
        isPreparationLegal(prepared.powerRef)
      ) {
        continue;
      }

      this.deps.preparedPowers.delete(owner, prepared.powerRef);
      removedPreparedPowers.push(prepared.powerRef);
    }

    return {
      illegalAssignments,
      removedPreparedPowers
    };
  }
}
