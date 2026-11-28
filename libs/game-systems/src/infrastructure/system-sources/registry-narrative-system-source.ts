import { Injectable } from '@nestjs/common';
import { NarrativeSystemSource, type NarrativeSystem } from '@storywarden/narrative';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry } from '../game-system-registry';

/** The narrative context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryNarrativeSystemSource extends NarrativeSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): NarrativeSystem {
    return this.registry.get(pin);
  }
}
