import type { SystemModulePin } from '@storywarden/shared/domain';
import {
  CombatSystemSource,
  type CombatSystem
} from '../application/ports/combat-system-source.port';
import type { CombatDefinitionsDocument } from '../domain/combat.types';

/** The pin of a spec's campaign: `example-fantasy@0.2.0`. */
export const combatPin: SystemModulePin = {
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
};

/**
 * Cadence definitions for specs: manual initiative, one `round` counter, a `main` slot that opens
 * on each turn and a `response` slot that opens each round, two travel paces and one rest kind,
 * with the given fields on top.
 */
export function createCombatDefinitions(
  overrides: Partial<CombatDefinitionsDocument> = {}
): CombatDefinitionsDocument {
  return {
    initiative: {
      mode: 'manual',
      ties: 'stable'
    },
    counters: [{ id: 'round' }],
    actionSlots: [
      { id: 'main', refreshOn: ['turn_started'] },
      { id: 'response', refreshOn: ['round_advanced'] }
    ],
    travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
    restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }],
    ...overrides
  };
}

/**
 * The system source game-systems binds, over one module a spec hands in: it answers `pin` (by
 * default `combatPin`), and any other pin throws.
 */
export class StaticCombatSystemSource extends CombatSystemSource {
  constructor(
    private readonly system: CombatSystem,
    private readonly pin: SystemModulePin = combatPin
  ) {
    super();
  }

  override get(pin: SystemModulePin): CombatSystem {
    if (
      pin.systemModuleId !== this.pin.systemModuleId ||
      pin.systemModuleVersion !== this.pin.systemModuleVersion
    ) {
      throw new Error(
        `No system module ${pin.systemModuleId}@${pin.systemModuleVersion} in this spec`
      );
    }

    return this.system;
  }
}
