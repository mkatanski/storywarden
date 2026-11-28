import type { SystemModulePin } from '@storywarden/shared/domain';
import type { CheckProfile } from '../../domain/check.types';

/**
 * The part of a loaded system module that the checks context reads: its optional resolution
 * profiles. game-systems imports checks, so checks owns this shape: a loaded module matches it,
 * and checks does not depend on the module loader's types.
 */
export interface ChecksSystem {
  resolution?: { profiles: CheckProfile[] };
}

/**
 * The system module a campaign is pinned to, as the checks context reads it. game-systems serves
 * it from its registry of loaded modules.
 */
export abstract class ChecksSystemSource {
  abstract get(pin: SystemModulePin): ChecksSystem;
}
