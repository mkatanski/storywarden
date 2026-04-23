import type { PackScopedRef } from '../capabilities/types.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';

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
