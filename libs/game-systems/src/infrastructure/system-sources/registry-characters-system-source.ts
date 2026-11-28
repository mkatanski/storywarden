import { Injectable } from '@nestjs/common';
import { CharactersSystemSource, type CharactersSystem } from '@storywarden/characters';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry } from '../game-system-registry';

/** The characters context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryCharactersSystemSource extends CharactersSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): CharactersSystem {
    return this.registry.get(pin);
  }
}
