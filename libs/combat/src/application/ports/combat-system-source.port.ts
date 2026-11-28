import type { SystemModulePin } from '@storywarden/shared/domain';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';

/**
 * The part of a loaded system module that the combat context reads: the combat definitions of its
 * optional `cadence` section. game-systems imports combat, so combat owns this shape: a loaded
 * module matches it, and combat does not depend on the module loader's types.
 */
export interface CombatSystem {
  cadence?: { definitions: CombatDefinitionsDocument };
}

/**
 * The system module a campaign is pinned to, as the combat context reads it. game-systems serves
 * it from its registry of loaded modules.
 */
export abstract class CombatSystemSource {
  abstract get(pin: SystemModulePin): CombatSystem;
}
