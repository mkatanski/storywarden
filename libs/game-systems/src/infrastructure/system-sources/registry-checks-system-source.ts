import { Injectable } from '@nestjs/common';
import { ChecksSystemSource, type ChecksSystem } from '@storywarden/checks';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry } from '../game-system-registry';

/** The checks context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryChecksSystemSource extends ChecksSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): ChecksSystem {
    return this.registry.get(pin);
  }
}
