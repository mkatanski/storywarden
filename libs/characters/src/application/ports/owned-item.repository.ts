import type { PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { OwnedItemInstance, OwnedItemLocation } from '../../domain/owned-collection.types';

/** Input of `OwnedItemRepository.create`. */
export type CreateOwnedItemInput = {
  id?: string;
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
  location: OwnedItemLocation;
  assignmentKey?: string;
  moduleState?: Record<string, unknown>;
};

/** Input of `OwnedItemRepository.updateLocation`. */
export type UpdateOwnedItemLocationInput = {
  id: string;
  location: OwnedItemLocation;
  assignmentKey?: string;
};

/** The item instances each runtime subject owns, with where each one is carried, equipped or assigned. */
export abstract class OwnedItemRepository {
  /** Inserts the item under `id`, or a new id, and returns the stored row. */
  abstract create(input: CreateOwnedItemInput): OwnedItemInstance;
  abstract get(id: string): OwnedItemInstance | null;
  /** Oldest first. */
  abstract listByOwner(owner: RuntimeSubjectRef): OwnedItemInstance[];
  /** Moves the item. A carried item keeps no assignment key. Returns `null` for an unknown id. */
  abstract updateLocation(input: UpdateOwnedItemLocationInput): OwnedItemInstance | null;
}
