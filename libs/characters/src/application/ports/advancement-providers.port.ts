import type { z } from 'zod';
import type { PackScopedRef } from '@storywarden/shared/domain';
import type {
  AdvancementDerivedActorStateConfig,
  AdvancementState,
  DerivedOutputDocument
} from '../../domain/advancement.types';
import type { OwnedCollectionRules } from '../../domain/owned-collection-rules';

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

/** One record of a system module's compendium, as an advancement provider reads it. */
export interface AdvancementCompendiumRecord {
  kind: string;
  id: string;
  name: string;
  relationships: ReadonlyArray<{ kind: string; target: PackScopedRef }>;
  data: unknown;
}

/**
 * The records of the pinned module's compendium, in the module's order, that a provider builds its
 * lookup from. A loaded module's compendium records match this shape.
 */
export type AdvancementCompendium = readonly AdvancementCompendiumRecord[];

export interface AdvancementDerivedStateCompileInput<TLookup> {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  /**
   * The character's owned items and prepared powers. `undefined` means a new character before its
   * collection is seeded, and the provider then reads the equipped items and prepared powers from
   * the sheet, which seeds them. A passed collection, even an empty one, is their only source.
   */
  runtimeCollections?: DerivedRuntimeCollectionsView;
  config: AdvancementDerivedActorStateConfig;
  lookup: TLookup;
}

/** One character's sheet, as a provider's owned-collection rules read it. */
export interface OwnedCollectionRulesInput<TLookup> {
  moduleSheet: Record<string, unknown>;
  config: AdvancementDerivedActorStateConfig;
  lookup: TLookup;
}

/**
 * One encounter entity, as a provider's derived cache for entities reads it: the compendium entry
 * it was instantiated from, and its module state, that entry's data.
 */
export interface EncounterEntityDerivedCacheInput<TLookup> {
  blueprintRef: PackScopedRef;
  moduleState: Record<string, unknown>;
  lookup: TLookup;
}

/**
 * A deterministic provider that compiles a character's advancement into derived state.
 * `TLookup` is the surface it reads authored rules data through; `lookupSchema` checks that a
 * caller-supplied lookup has that shape. `createLookup` builds that surface from the compendium of
 * the module that names the provider, so the provider keeps no copy of a module's data.
 * `ownedCollectionRules` sets the system's rules for one character's owned items and prepared
 * powers from its sheet, the same input `compile` reads; a provider without them leaves every
 * change the runtime allows legal. `encounterEntityDerivedCache` computes an encounter entity's
 * derived cache from its module state, at the paths a character's cache uses, so resolution
 * profiles read a creature as they read a character; a provider without it leaves every entity an
 * empty cache.
 */
export interface AdvancementDerivedStateProvider<TLookup extends AdvancementDerivedStateLookup> {
  id: string;
  version: string;
  lookupSchema: z.ZodType<TLookup>;
  createLookup?: (compendium: AdvancementCompendium) => TLookup;
  compile: (input: AdvancementDerivedStateCompileInput<TLookup>) => CompiledCharacterDerivedState;
  ownedCollectionRules?: (input: OwnedCollectionRulesInput<TLookup>) => OwnedCollectionRules;
  encounterEntityDerivedCache?: (
    input: EncounterEntityDerivedCacheInput<TLookup>
  ) => Record<string, unknown>;
}

/**
 * A provider as the registry and the derived-state service hold it: its lookup type is erased,
 * and `compile`, `ownedCollectionRules` and `encounterEntityDerivedCache` check the lookup they
 * are given (see `withLookupCheck`).
 */
export interface RegisteredAdvancementDerivedStateProvider {
  id: string;
  version: string;
  createLookup?: (compendium: AdvancementCompendium) => AdvancementDerivedStateLookup;
  compile: (
    input: AdvancementDerivedStateCompileInput<AdvancementDerivedStateLookup>
  ) => CompiledCharacterDerivedState;
  ownedCollectionRules?: (
    input: OwnedCollectionRulesInput<AdvancementDerivedStateLookup>
  ) => OwnedCollectionRules;
  encounterEntityDerivedCache?: (
    input: EncounterEntityDerivedCacheInput<AdvancementDerivedStateLookup>
  ) => Record<string, unknown>;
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
