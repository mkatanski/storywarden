import { z } from 'zod';
import { safeJsonPointerPathSchema } from '../characters/json-pointer.js';
import type {
  AdvancementState,
  DerivedOutputDocument,
  PackScopedRef
} from '../capabilities/types.js';

export const lookupRoleRequirementSchema = z.enum(['required', 'optional']);

export const advancementDerivedActorStateConfigSchema = z
  .object({
    canonicalAdvancementPath: safeJsonPointerPathSchema,
    lookupRoles: z
      .record(z.string().min(1), lookupRoleRequirementSchema)
      .default({}),
    compatibility: z
      .object({
        derivedCacheLayout: z.string().trim().min(1)
      })
      .strict()
  })
  .strict();

export type AdvancementDerivedActorStateConfig = z.infer<
  typeof advancementDerivedActorStateConfigSchema
>;

export type ProviderAdvancementTrackView = {
  trackId: string;
  trackRef: PackScopedRef;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
};

export type ProviderAdvancementView = {
  tracks: ProviderAdvancementTrackView[];
};

export type CompiledCharacterDerivedState = {
  advancementState: AdvancementState;
  providerAdvancementView: ProviderAdvancementView;
  document: DerivedOutputDocument;
  derivedCacheView: Record<string, unknown>;
};

export type DerivedRuntimeCollectionItemView = {
  itemRef: PackScopedRef;
  location: string;
  assignmentKey?: string;
};

export type DerivedRuntimeCollectionsView = {
  ownedItems: DerivedRuntimeCollectionItemView[];
  preparedPowerRefs: PackScopedRef[];
};

export type AdvancementDerivedStateProvider = {
  id: string;
  version: string;
  createDefaultLookup?: () => Record<string, unknown>;
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    runtimeCollections?: DerivedRuntimeCollectionsView;
    config: AdvancementDerivedActorStateConfig;
    lookup: Record<string, unknown>;
  }): CompiledCharacterDerivedState;
};
