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
  /**
   * What the pinned module's rules say about the character's prepared powers, in words: which it
   * may prepare and how many. Empty when the module sets no such rules.
   */
  preparationRules: string[];
  /**
   * Why the module's rules could not be read from the character's stored sheet, when they could
   * not; `preparationRules` is then empty, and a change of the collection fails.
   */
  preparationRulesUnavailable?: string;
};

/** A power a reconciliation unprepared, and why: no longer granted, or the rules' reason. */
export type RemovedPreparedPower = {
  powerRef: PackScopedRef;
  reason: string;
};

/**
 * An item a reconciliation moved back to carried, from where it was (equipped or assigned), with
 * the rules' reason.
 */
export type ItemMovedToCarried = {
  itemInstanceId: string;
  itemRef: PackScopedRef;
  from: { location: Exclude<OwnedItemLocation, 'carried'>; assignmentKey?: string };
  reason: string;
};

/**
 * What a reconciliation of a character's collection changed: the items it moved back to carried
 * and the powers it unprepared.
 */
export type CharacterCollectionsReconciliation = {
  itemsMovedToCarried: ItemMovedToCarried[];
  removedPreparedPowers: RemovedPreparedPower[];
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
