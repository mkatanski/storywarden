import { Injectable } from '@nestjs/common';
import {
  CharacterRulesLookups,
  createDefaultAdvancementLookup,
  type AdvancementDerivedStateLookup
} from '@storywarden/characters';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { BuiltInAdvancementProviders } from '../built-in-advancement-providers';
import { GameSystemRegistry } from '../game-system-registry';

/**
 * The characters context's rules lookups, served from the registry of loaded modules: the default
 * lookup of the built-in provider a pinned module names.
 */
@Injectable()
export class RegistryCharacterRulesLookups extends CharacterRulesLookups {
  constructor(
    private readonly registry: GameSystemRegistry,
    private readonly providers: BuiltInAdvancementProviders
  ) {
    super();
  }

  override advancementDerivedStateLookup(
    pin: SystemModulePin
  ): AdvancementDerivedStateLookup | undefined {
    return createDefaultAdvancementLookup(this.registry.get(pin), this.providers.registry);
  }
}
