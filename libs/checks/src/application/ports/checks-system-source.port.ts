import type { ResolutionProfile } from '../../domain/check.types';

/**
 * The part of a loaded system module that the resolution campaign module reads: its optional
 * resolution profiles. The game-system domain imports resolution, so resolution owns this port: a
 * loaded module matches it by shape.
 */
export interface ResolutionSystem {
  resolution?: { profiles: ResolutionProfile[] };
}
