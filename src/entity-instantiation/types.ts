import type { EntityBlueprintRef } from '../capabilities/types.js';

export type InstantiatedEncounterEntity = {
  id: string;
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayName: string;
  summary: string[];
  sideKey?: string;
  moduleState: Record<string, unknown>;
  status: 'active' | 'removed';
  createdAt: string;
  updatedAt: string;
};
