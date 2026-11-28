import type { SystemModulePin } from '@storywarden/shared/domain';
import type {
  AdvancementDerivedStateLookup,
  OwnedRuntimeCollectionsLookup
} from './characters.ports';

/**
 * The rules data of a pinned system module that the character services read and the module does
 * not hold as data: the lookup its advancement provider compiles with, and the legality rules for
 * owned items and prepared powers. game-systems serves it from the provider the module names.
 */
export abstract class CharacterRulesLookups {
  /**
   * The lookup the pinned module's advancement provider compiles with; `undefined` when the module
   * has no provider or its provider has no default lookup. A module that compiles advancement
   * cannot play without one.
   */
  abstract advancementDerivedStateLookup(
    pin: SystemModulePin
  ): AdvancementDerivedStateLookup | undefined;

  /**
   * The legality rules for the owned items and prepared powers of the pinned module's characters;
   * `undefined`, or a rule the lookup does not have, allows everything.
   */
  abstract ownedRuntimeCollectionsLookup(
    pin: SystemModulePin
  ): OwnedRuntimeCollectionsLookup | undefined;
}
