import { Injectable } from '@nestjs/common';
import { RulesSystemSource, type RulesSystem } from '@storywarden/rules';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry } from '../game-system-registry';

/** The rules context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryRulesSystemSource extends RulesSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): RulesSystem {
    return this.registry.get(pin);
  }
}
