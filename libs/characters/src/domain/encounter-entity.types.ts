import { packScopedRefSchema, type PackScopedRef } from '@storywarden/shared/domain';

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

/** What a new encounter entity is built from: its name, summary and module state. */
export type EncounterBlueprint = {
  name: string;
  summary: string[];
  moduleState?: Record<string, unknown>;
};
