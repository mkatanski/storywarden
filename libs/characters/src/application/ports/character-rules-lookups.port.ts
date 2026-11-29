import type { SystemModulePin } from '@storywarden/shared/domain';
import type { AdvancementDerivedStateLookup } from './advancement-providers.port';

/**
 * The rules data of a pinned system module that the character services read and the module does
 * not hold as data: the lookup its advancement provider compiles with. game-systems serves it from
 * the provider the module names.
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
}
