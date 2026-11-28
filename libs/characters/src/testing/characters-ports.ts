import { Global, Module, type DynamicModule } from '@nestjs/common';
import { RulesSystemSource } from '@storywarden/rules';
import { StaticRulesSystemSource } from '@storywarden/rules/testing';
import { AdvancementProviders } from '../application/ports/advancement-providers.port';
import { CharacterRulesLookups } from '../application/ports/character-rules-lookups.port';
import { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import { CombatantRemoval } from '../application/ports/combatant-removal.port';

/** The ports other contexts implement, as a spec hands them to `CharactersModule`. */
export type CharactersPorts = {
  systems: CharactersSystemSource;
  advancementProviders: AdvancementProviders;
  rulesLookups: CharacterRulesLookups;
  combatantRemoval: CombatantRemoval;
  /**
   * The rules system source of `RulesModule`, which `CharactersModule` imports; by default
   * `example-fantasy@0.2.0` without rules sections. A module that imports `CharactersModule` may
   * not import rules, so its spec binds the port here.
   */
  rulesSystems?: RulesSystemSource;
};

/**
 * Binds the ports `CharactersModule` and the rules module it imports inject, as
 * `ContextPortsModule` does in the application.
 */
@Global()
@Module({})
export class CharactersPortsModule {
  static forSpec(ports: CharactersPorts): DynamicModule {
    return {
      module: CharactersPortsModule,
      providers: [
        { provide: CharactersSystemSource, useValue: ports.systems },
        { provide: AdvancementProviders, useValue: ports.advancementProviders },
        { provide: CharacterRulesLookups, useValue: ports.rulesLookups },
        { provide: CombatantRemoval, useValue: ports.combatantRemoval },
        {
          provide: RulesSystemSource,
          useValue: ports.rulesSystems ?? new StaticRulesSystemSource()
        }
      ],
      exports: [
        CharactersSystemSource,
        AdvancementProviders,
        CharacterRulesLookups,
        CombatantRemoval,
        RulesSystemSource
      ]
    };
  }
}
