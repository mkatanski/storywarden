import type { z } from 'zod';
import type { PackScopedRef } from '@storywarden/shared/domain';
import type {
  AdvancementDerivedActorStateConfig,
  AdvancementState,
  DerivedOutputDocument
} from '../../domain/advancement.types';

// The advancement-derived-state provider contract, and the port that serves the providers an app
// ships. System-specific code in `libs/plugins/` implements the contract.

export interface ProviderAdvancementTrackView {
  trackId: string;
  trackRef: PackScopedRef;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
}

export interface ProviderAdvancementView {
  tracks: ProviderAdvancementTrackView[];
}

export interface CompiledCharacterDerivedState {
  advancementState: AdvancementState;
  providerAdvancementView: ProviderAdvancementView;
  document: DerivedOutputDocument;
  derivedCacheView: Record<string, unknown>;
}

export interface DerivedRuntimeCollectionItemView {
  itemRef: PackScopedRef;
  location: string;
  assignmentKey?: string;
}

export interface DerivedRuntimeCollectionsView {
  ownedItems: DerivedRuntimeCollectionItemView[];
  preparedPowerRefs: PackScopedRef[];
}

/**
 * A lookup as callers hold it: an object whose shape only the provider it is meant for knows.
 * The provider checks it with its `lookupSchema` before compiling.
 */
export type AdvancementDerivedStateLookup = Record<string, unknown>;

export interface AdvancementDerivedStateCompileInput<TLookup> {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  config: AdvancementDerivedActorStateConfig;
  lookup: TLookup;
}

/**
 * A deterministic provider that compiles a character's advancement into derived state.
 * `TLookup` is the surface it reads authored rules data through; `lookupSchema` checks that a
 * caller-supplied lookup has that shape.
 */
export interface AdvancementDerivedStateProvider<TLookup extends AdvancementDerivedStateLookup> {
  id: string;
  version: string;
  lookupSchema: z.ZodType<TLookup>;
  createDefaultLookup?: () => TLookup;
  compile: (input: AdvancementDerivedStateCompileInput<TLookup>) => CompiledCharacterDerivedState;
}

/**
 * A provider as the registry and the derived-state service hold it: its lookup type is erased,
 * and `compile` checks the lookup it is given (see `withLookupCheck`).
 */
export interface RegisteredAdvancementDerivedStateProvider {
  id: string;
  version: string;
  createDefaultLookup?: () => AdvancementDerivedStateLookup;
  compile: (
    input: AdvancementDerivedStateCompileInput<AdvancementDerivedStateLookup>
  ) => CompiledCharacterDerivedState;
}

/**
 * The advancement-derived-state providers an app ships, keyed by provider id. game-systems'
 * `BuiltInAdvancementProviders` assembles it; module validation takes it as an argument, and the
 * derived-state service reads it through `AdvancementProviders`.
 */
export type AdvancementDerivedStateProviderRegistry = Readonly<
  Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>
>;

/**
 * The advancement-derived-state providers the runtime resolves a module's provider in. Provider
 * code is system-specific: game-systems registers the built-in providers and implements this port,
 * and characters, which game-systems imports, owns it.
 */
export abstract class AdvancementProviders {
  abstract readonly registry: AdvancementDerivedStateProviderRegistry;
}
