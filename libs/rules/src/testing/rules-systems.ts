import type { SystemModulePin } from '@storywarden/shared/domain';
import { RulesSystemSource, type RulesSystem } from '../application/ports/rules-system-source.port';

/**
 * The system source game-systems binds, over the modules a spec hands in: each answers the pin of
 * its id and version, and any other pin throws. By default it holds `example-fantasy@0.2.0` with
 * no rules sections and no compendium.
 */
export class StaticRulesSystemSource extends RulesSystemSource {
  private readonly systems: Map<string, RulesSystem>;

  constructor(...systems: RulesSystem[]) {
    super();
    const served =
      systems.length > 0 ? systems : [{ id: 'example-fantasy', version: '0.2.0', rules: [] }];
    this.systems = new Map(served.map((system) => [`${system.id}@${system.version}`, system]));
  }

  override get(pin: SystemModulePin): RulesSystem {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const system = this.systems.get(key);

    if (!system) {
      throw new Error(`No system module ${key} in this spec`);
    }

    return system;
  }
}
