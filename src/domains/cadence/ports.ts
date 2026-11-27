import type { CadenceDefinitionsDocument } from './types.js';

/**
 * The part of a loaded system module that the cadence session module reads: its optional cadence
 * definitions. The game-system domain imports cadence, so cadence owns this port: a loaded module
 * matches it by shape.
 */
export interface CadenceSystem {
  cadence?: { definitions: CadenceDefinitionsDocument };
}
