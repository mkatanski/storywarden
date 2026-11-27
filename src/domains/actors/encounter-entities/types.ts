import { packScopedRefSchema, type PackScopedRef } from '#domains/rules/types.js';

export const entityBlueprintRefSchema = packScopedRefSchema;
export type EntityBlueprintRef = PackScopedRef;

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
