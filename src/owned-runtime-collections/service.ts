import type { PackScopedRef } from '../capabilities/types.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { OwnedItemRepository } from '../db/repositories/owned-item-repository.js';
import type { PreparedPowerRepository } from '../db/repositories/prepared-power-repository.js';
import type {
  GrantedPowerAccessView,
  OwnedItemInstance,
  OwnedItemLocation,
  PowerStateView,
  PreparedPowerState
} from './types.js';

type CharacterOwnerRef = Extract<RuntimeSubjectRef, { kind: 'character' }>;

export type OwnedRuntimeCollectionsService = {
  getOwnedItem(itemInstanceId: string): OwnedItemInstance | null;
  listGrantedPowerRefs(owner: RuntimeSubjectRef): PackScopedRef[];
  grantItem(input: {
    owner: RuntimeSubjectRef;
    itemRef: PackScopedRef;
    quantity: number;
  }): OwnedItemInstance;
  setItemLocation(input: {
    itemInstanceId: string;
    location: OwnedItemLocation;
    assignmentKey?: string;
  }): OwnedItemInstance;
  listOwnedItems(owner: RuntimeSubjectRef): OwnedItemInstance[];
  preparePower(input: {
    owner: RuntimeSubjectRef;
    powerRef: PackScopedRef;
  }): PreparedPowerState;
  unpreparePower(input: {
    owner: RuntimeSubjectRef;
    powerRef: PackScopedRef;
  }): void;
  listPowerState(owner: RuntimeSubjectRef): PowerStateView;
  reconcileCharacterCollections(input: {
    owner: RuntimeSubjectRef;
    grantedPowerRefs: PackScopedRef[];
    isItemAssignmentLegal: (item: OwnedItemInstance) => boolean;
    isPreparationLegal: (powerRef: PackScopedRef) => boolean;
  }): {
    illegalAssignments: Array<{
      itemInstanceId: string;
      fromLocation: Exclude<OwnedItemLocation, 'carried'>;
      assignmentKey?: string;
    }>;
    removedPreparedPowers: PackScopedRef[];
  };
};

export type OwnedRuntimeCollectionsServiceInput = {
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

function assertPhase1Owner(owner: RuntimeSubjectRef): asserts owner is CharacterOwnerRef {
  if (owner.kind !== 'character') {
    throw new Error('Phase 1 owned runtime collections only support character owners');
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

export function createOwnedRuntimeCollectionsService(
  input: OwnedRuntimeCollectionsServiceInput
): OwnedRuntimeCollectionsService {
  return {
    getOwnedItem(itemInstanceId) {
      return input.ownedItems.get(itemInstanceId);
    },
    listGrantedPowerRefs(owner) {
      assertPhase1Owner(owner);
      return input.listGrantedPowerRefs(owner);
    },
    grantItem({ owner, itemRef, quantity }) {
      assertPhase1Owner(owner);

      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error('Owned item quantity must be a positive integer');
      }

      return input.ownedItems.create({
        owner,
        itemRef,
        quantity,
        location: 'carried',
        moduleState: {}
      });
    },
    setItemLocation({ itemInstanceId, location, assignmentKey }) {
      const existing = input.ownedItems.get(itemInstanceId);

      if (!existing) {
        throw new Error(`Owned item not found: ${itemInstanceId}`);
      }

      assertPhase1Owner(existing.owner);
      input.validateItemLocation?.({
        owner: existing.owner,
        item: existing,
        location,
        ...(assignmentKey !== undefined ? { assignmentKey } : {})
      });

      const updated = input.ownedItems.updateLocation({
        id: itemInstanceId,
        location,
        assignmentKey
      });

      if (!updated) {
        throw new Error(`Owned item not found: ${itemInstanceId}`);
      }

      return updated;
    },
    listOwnedItems(owner) {
      assertPhase1Owner(owner);
      return input.ownedItems.listByOwner(owner);
    },
    preparePower({ owner, powerRef }) {
      assertPhase1Owner(owner);
      const grantedPowerRefs = input.listGrantedPowerRefs(owner);

      if (!hasPowerRef(grantedPowerRefs, powerRef)) {
        throw new Error(`Power is not granted: ${powerRef.kind}:${powerRef.id}`);
      }

      input.validatePreparedPower?.({
        owner,
        powerRef,
        grantedPowerRefs,
        preparedPowerRefs: input.preparedPowers.listByOwner(owner).map((entry) => entry.powerRef)
      });

      return input.preparedPowers.create({
        owner,
        powerRef
      });
    },
    unpreparePower({ owner, powerRef }) {
      assertPhase1Owner(owner);
      input.preparedPowers.delete(owner, powerRef);
    },
    listPowerState(owner) {
      assertPhase1Owner(owner);
      const grantedPowerRefs = input.listGrantedPowerRefs(owner);

      return {
        granted: buildGrantedView(owner, grantedPowerRefs),
        prepared: input.preparedPowers.listByOwner(owner)
      };
    },
    reconcileCharacterCollections({
      owner,
      grantedPowerRefs,
      isItemAssignmentLegal,
      isPreparationLegal
    }) {
      assertPhase1Owner(owner);
      const illegalAssignments: Array<{
        itemInstanceId: string;
        fromLocation: Exclude<OwnedItemLocation, 'carried'>;
        assignmentKey?: string;
      }> = [];
      const removedPreparedPowers: PackScopedRef[] = [];

      for (const item of input.ownedItems.listByOwner(owner)) {
        if (item.location === 'carried' || isItemAssignmentLegal(item)) {
          continue;
        }

        input.ownedItems.updateLocation({
          id: item.id,
          location: 'carried'
        });
        illegalAssignments.push({
          itemInstanceId: item.id,
          fromLocation: item.location,
          ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
        });
      }

      for (const prepared of input.preparedPowers.listByOwner(owner)) {
        if (
          hasPowerRef(grantedPowerRefs, prepared.powerRef) &&
          isPreparationLegal(prepared.powerRef)
        ) {
          continue;
        }

        input.preparedPowers.delete(owner, prepared.powerRef);
        removedPreparedPowers.push(prepared.powerRef);
      }

      return {
        illegalAssignments,
        removedPreparedPowers
      };
    }
  };
}
