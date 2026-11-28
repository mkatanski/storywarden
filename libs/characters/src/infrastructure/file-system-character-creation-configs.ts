import { Injectable } from '@nestjs/common';
import type { SystemModulePin } from '@storywarden/shared/domain';
import type { CreationConfig } from '../domain/character-creation.types';
import { CharacterCreationConfigs } from '../application/ports/character-creation-configs.port';
import { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import { loadCharacterCreationConfig } from './character-creation-config.loader';
import { PinnedModuleCache } from './pinned-module-cache';

/** The creation config file of each pinned module, read and checked on its first use. */
@Injectable()
export class FileSystemCharacterCreationConfigs extends CharacterCreationConfigs {
  private readonly configs = new PinnedModuleCache<CreationConfig>();

  constructor(private readonly systems: CharactersSystemSource) {
    super();
  }

  override configFor(pin: SystemModulePin): CreationConfig {
    return this.configs.get(pin, () =>
      loadCharacterCreationConfig(this.systems.get(pin).character.creationPath)
    );
  }
}
