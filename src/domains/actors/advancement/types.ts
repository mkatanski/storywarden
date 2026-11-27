import { z } from 'zod';
import { safeJsonPointerPathSchema } from '#shared/json-pointer.js';
import type {
  AdvancementState,
  DerivedOutputDocument,
  PackScopedRef
} from '#system-modules/capabilities.js';

export const advancementDerivedActorStateConfigSchema = z
  .object({
    canonicalAdvancementPath: safeJsonPointerPathSchema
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

/**
 * A lookup as callers hold it: an object whose shape only the provider it is meant for knows.
 * The provider checks it with its `lookupSchema` before compiling.
 */
export type AdvancementDerivedStateLookup = Record<string, unknown>;

export type AdvancementDerivedStateCompileInput<TLookup> = {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  config: AdvancementDerivedActorStateConfig;
  lookup: TLookup;
};

/**
 * A deterministic provider that compiles a character's advancement into derived state.
 * `TLookup` is the surface it reads authored rules data through; `lookupSchema` checks that a
 * caller-supplied lookup has that shape.
 */
export type AdvancementDerivedStateProvider<TLookup extends AdvancementDerivedStateLookup> = {
  id: string;
  version: string;
  lookupSchema: z.ZodType<TLookup>;
  createDefaultLookup?: () => TLookup;
  compile: (input: AdvancementDerivedStateCompileInput<TLookup>) => CompiledCharacterDerivedState;
};

/**
 * A provider as the registry and the derived-state service hold it: its lookup type is erased,
 * and `compile` checks the lookup it is given (see `withLookupCheck`).
 */
export type RegisteredAdvancementDerivedStateProvider = {
  id: string;
  version: string;
  createDefaultLookup?: () => AdvancementDerivedStateLookup;
  compile: (
    input: AdvancementDerivedStateCompileInput<AdvancementDerivedStateLookup>
  ) => CompiledCharacterDerivedState;
};
