import { Global, Module, type DynamicModule } from '@nestjs/common';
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
};

/** Binds the ports `CharactersModule` injects, as `ContextPortsModule` does in the application. */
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
        { provide: CombatantRemoval, useValue: ports.combatantRemoval }
      ],
      exports: [
        CharactersSystemSource,
        AdvancementProviders,
        CharacterRulesLookups,
        CombatantRemoval
      ]
    };
  }
}
