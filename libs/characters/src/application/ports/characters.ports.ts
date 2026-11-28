import type { z } from 'zod';
import type { PackScopedRef } from '@storywarden/shared/domain';
import type {
  AdvancementDerivedActorStateConfig,
  AdvancementState,
  DerivedOutputDocument
} from '../../domain/advancement.types';
import type { RuntimeCharacterRecord } from '../../domain/character.types';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';

// The contracts of the characters context that no Nest provider is injected as: the system
// shape the advancement checks read, the legality rules `CharacterRulesLookups` serves, and the
// advancement-derived-state provider contract. The ports that providers inject sit in their own
// `*.port.ts` and `*.repository.ts` files next to this one.

/** A system module's `advancement_derived_actor_state` capability, as the module loader resolves it. */
export interface AdvancementDerivedActorStateContract {
  provider: string;
  configPath: string;
  config: AdvancementDerivedActorStateConfig;
}

/**
 * The parts of a loaded system module that the advancement-derived-state service and
 * `assertAdvancementDerivedStateLookupConfigured` read. game-systems imports characters, so
 * characters owns this shape: a loaded module matches it, and characters does not depend on the
 * module loader's types.
 */
export interface AdvancementDerivedStateSystem {
  id?: string;
  version?: string;
  advancementDerivedActorState?: AdvancementDerivedActorStateContract;
}

/**
 * A system's optional legality rules for owned items and prepared powers, which
 * `CharacterRulesLookups` serves. A missing rule allows everything.
 */
export interface OwnedRuntimeCollectionsLookup {
  isItemAssignmentLegal?: (input: {
    character: RuntimeCharacterRecord;
    item: OwnedItemInstance;
  }) => boolean;
  isPreparationLegal?: (input: {
    character: RuntimeCharacterRecord;
    powerRef: PackScopedRef;
    preparedPowerRefs?: PackScopedRef[];
    grantedPowerRefs?: PackScopedRef[];
  }) => boolean;
}

// The advancement-derived-state provider contract. System-specific code in `libs/plugins/`
// implements it, and the app registers the providers where it is wired.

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
 * The advancement-derived-state providers an app ships, keyed by provider id. The app assembles
 * it where it is wired and passes it to module validation and to the derived-state service.
 */
export type AdvancementDerivedStateProviderRegistry = Readonly<
  Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>
>;
