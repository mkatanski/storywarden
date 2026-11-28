import type { PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';

/** The owner of a collection: only characters own items and prepared powers. */
export type CharacterOwnerRef = Extract<RuntimeSubjectRef, { kind: 'character' }>;

export const ownedItemLocationValues = ['carried', 'equipped', 'assigned'] as const;

export type OwnedItemLocation = (typeof ownedItemLocationValues)[number];

export type OwnedItemInstance = {
  id: string;
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
  location: OwnedItemLocation;
  assignmentKey?: string;
  moduleState: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type GrantedPowerAccessView = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
  source: string;
};

export type PreparedPowerState = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
  preparedAt: string;
};

export type PowerStateView = {
  granted: GrantedPowerAccessView[];
  prepared: PreparedPowerState[];
};

/** An item whose assignment became illegal, which reconciliation moved back to `carried`. */
export type IllegalItemAssignment = {
  itemInstanceId: string;
  fromLocation: Exclude<OwnedItemLocation, 'carried'>;
  assignmentKey?: string;
};

/** What a reconciliation of a character's collection changed. */
export type CharacterCollectionsReconciliation = {
  illegalAssignments: IllegalItemAssignment[];
  removedPreparedPowers: PackScopedRef[];
};

/** A grant of items to a runtime subject, which must be a character. */
export type GrantOwnedItemInput = {
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
};

/** A move of an owned item, with the assignment key that places it. */
export type SetOwnedItemLocationInput = {
  itemInstanceId: string;
  location: OwnedItemLocation;
  assignmentKey?: string;
};

/** A power of a runtime subject, which must be a character, to prepare or unprepare. */
export type PowerOfOwnerInput = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
};
