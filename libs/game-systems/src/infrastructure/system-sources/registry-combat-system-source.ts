import { Injectable } from '@nestjs/common';
import { CombatSystemSource, type CombatSystem } from '@storywarden/combat';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry } from '../game-system-registry';

/** The combat context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryCombatSystemSource extends CombatSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): CombatSystem {
    return this.registry.get(pin);
  }
}
