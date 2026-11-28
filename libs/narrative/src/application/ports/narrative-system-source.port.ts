import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';

/**
 * The part of a loaded system module that the narrative campaign module reads: its optional
 * narrative definitions. The game-system domain imports narrative, so narrative owns this port: a
 * loaded module matches it by shape.
 */
export interface NarrativeSystem {
  narrative?: { definitions: NarrativeDefinitionsDocument };
}
