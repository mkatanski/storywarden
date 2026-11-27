import type { PackScopedRef } from '#domains/rules/index.js';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import type { OwnedItemRepository } from './owned-item-repository.js';
import type { PreparedPowerRepository } from './prepared-power-repository.js';
import type {
  GrantedPowerAccessView,
  OwnedItemInstance,
  OwnedItemLocation,
  PowerStateView,
  PreparedPowerState
} from './types.js';

type CharacterOwnerRef = Extract<RuntimeSubjectRef, { kind: 'character' }>;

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
 * granted, and the system module's optional rules for item locations and power preparation.
 */
export type OwnedRuntimeCollectionsServiceDeps = {
  ownedItems: OwnedItemRepository;
  preparedPowers: PreparedPowerRepository;
  listGrantedPowerRefs: (owner: CharacterOwnerRef) => PackScopedRef[];
  validateItemLocation?: (input: {
    owner: CharacterOwnerRef;
    item: OwnedItemInstance;
    location: OwnedItemLocation;
    assignmentKey?: string;
  }) => void;
  validatePreparedPower?: (input: {
    owner: CharacterOwnerRef;
    powerRef: PackScopedRef;
    grantedPowerRefs: PackScopedRef[];
    preparedPowerRefs: PackScopedRef[];
  }) => void;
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
    return this.deps.listGrantedPowerRefs(owner);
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
    this.deps.validateItemLocation?.({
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
    const grantedPowerRefs = this.deps.listGrantedPowerRefs(owner);

    if (!hasPowerRef(grantedPowerRefs, powerRef)) {
      throw new Error(`Power is not granted: ${powerRef.kind}:${powerRef.id}`);
    }

    this.deps.validatePreparedPower?.({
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
    const grantedPowerRefs = this.deps.listGrantedPowerRefs(owner);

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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createOwnedRuntimeCollectionsService(
  deps: OwnedRuntimeCollectionsServiceDeps
): OwnedRuntimeCollectionsService {
  return new OwnedRuntimeCollectionsService(deps);
}
