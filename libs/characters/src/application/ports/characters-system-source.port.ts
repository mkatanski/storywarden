import type { SystemModulePin } from '@storywarden/shared/domain';
import type { EffectsDocument, ResourcesDocument } from '../../domain/character-state.types';
import type { AdvancementDerivedActorStateConfig } from '../../domain/advancement.types';
import type { OwnedItemLocation } from '../../domain/owned-collection.types';
import type { AdvancementCompendium } from './advancement-providers.port';

/** A system module's `advancement_derived_actor_state` capability, as the module loader resolves it. */
export interface AdvancementDerivedActorStateContract {
  provider: string;
  configPath: string;
  config: AdvancementDerivedActorStateConfig;
}

/**
 * The parts of a loaded system module that the advancement-derived-state service,
 * `assertAdvancementDerivedStateLookupConfigured` and `createAdvancementLookup` read: its
 * advancement capability, and the compendium its provider builds a lookup from. game-systems
 * imports characters, so characters owns this shape: a loaded module matches it, and characters
 * does not depend on the module loader's types.
 */
export interface AdvancementDerivedStateSystem {
  id?: string;
  version?: string;
  advancementDerivedActorState?: AdvancementDerivedActorStateContract;
  compendium?: { records: AdvancementCompendium };
}

/**
 * The parts of a loaded system module that the characters context reads: its resource and effect
 * definitions, its character contract and templates, and its advancement capability. game-systems
 * imports characters, so characters owns this shape: a loaded module matches it, and characters
 * does not depend on the module loader's types.
 */
export interface CharactersSystem extends AdvancementDerivedStateSystem {
  id: string;
  version: string;
  resources: ResourcesDocument;
  effects: EffectsDocument;
  character: {
    schemaPath: string;
    creationPath: string;
    mappings: {
      displayName: string;
      summary: string[];
    };
    runtimeCollections?: {
      itemSeeds: Array<{
        path: string;
        kind: string;
        location: OwnedItemLocation;
        assignmentKey?: string;
      }>;
      preparedPowerSeeds: Array<{
        path: string;
        kind: string;
      }>;
    };
  };
  templates?: {
    charactersRoot: string;
  };
}

/**
 * The system module a campaign is pinned to, as the characters context reads it. game-systems
 * serves it from its registry of loaded modules.
 */
export abstract class CharactersSystemSource {
  abstract get(pin: SystemModulePin): CharactersSystem;
}
