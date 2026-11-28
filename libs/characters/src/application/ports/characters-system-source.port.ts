import type { SystemModulePin } from '@storywarden/shared/domain';
import type { EffectsDocument, ResourcesDocument } from '../../domain/character-state.types';
import type { OwnedItemLocation } from '../../domain/owned-collection.types';
import type { AdvancementDerivedStateSystem } from './characters.ports';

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
