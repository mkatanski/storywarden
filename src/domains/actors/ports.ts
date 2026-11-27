import type { AdvancementDerivedActorStateConfig } from './advancement/types.js';

/** A system module's `advancement_derived_actor_state` capability, as the module loader resolves it. */
export interface AdvancementDerivedActorStateContract {
  provider: string;
  configPath: string;
  config: AdvancementDerivedActorStateConfig;
}

/**
 * The parts of a loaded system module that the advancement-derived-state service and
 * `assertAdvancementDerivedStateLookupConfigured` read. The game-system domain imports actors, so
 * actors owns this port: a loaded module matches it by shape, and the actors domain does not
 * depend on the module loader's types.
 */
export interface AdvancementDerivedStateSystem {
  id?: string;
  version?: string;
  advancementDerivedActorState?: AdvancementDerivedActorStateContract;
}
