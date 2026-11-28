import type { SystemModulePin } from '@storywarden/shared/domain';
import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';

/**
 * The part of a loaded system module that the narrative context reads: its optional narrative
 * definitions. game-systems imports narrative, so narrative owns this shape: a loaded module
 * matches it, and narrative does not depend on the module loader's types.
 */
export interface NarrativeSystem {
  narrative?: { definitions: NarrativeDefinitionsDocument };
}

/**
 * The system module a campaign is pinned to, as the narrative context reads it. game-systems
 * serves it from its registry of loaded modules.
 */
export abstract class NarrativeSystemSource {
  abstract get(pin: SystemModulePin): NarrativeSystem;
}
