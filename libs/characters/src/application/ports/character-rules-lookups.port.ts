import type { SystemModulePin } from '@storywarden/shared/domain';
import type { AdvancementDerivedStateLookup } from './advancement-providers.port';

/**
 * The rules data of a pinned system module that the character services read: the lookup its
 * advancement provider compiles with. game-systems serves it from the provider the module names,
 * which builds it from the module's compendium.
 */
export abstract class CharacterRulesLookups {
  /**
   * The lookup the pinned module's advancement provider compiles with, built from the module's
   * compendium; `undefined` when the module has no provider or its provider builds no lookup. A
   * module that compiles advancement cannot play without one.
   */
  abstract advancementDerivedStateLookup(
    pin: SystemModulePin
  ): AdvancementDerivedStateLookup | undefined;
}
