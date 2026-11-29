import { Global, Module, type DynamicModule } from '@nestjs/common';
import {
  AdvancementProviders,
  CharacterRulesLookups,
  CharactersSystemSource,
  CombatantRemoval,
  SessionEncounters
} from '@storywarden/characters';
import { ChecksSystemSource } from '@storywarden/checks';
import {
  CombatantRemover,
  CombatModule,
  CombatSessionEncounters,
  CombatSystemSource
} from '@storywarden/combat';
import {
  BuiltInAdvancementProviders,
  RegistryCharacterRulesLookups,
  RegistryCharactersSystemSource,
  RegistryChecksSystemSource,
  RegistryCombatSystemSource,
  RegistryNarrativeSystemSource,
  RegistryRulesSystemSource
} from '@storywarden/game-systems';
import { NarrativeSystemSource } from '@storywarden/narrative';
import { RulesSystemSource } from '@storywarden/rules';

/**
 * The bindings of the ports that point up the dependency graph: a port one context owns and a
 * context that depends on it implements, such as the advancement providers, the system
 * definitions and the character rules lookups `game-systems` serves, and the combatant removal
 * and the encounters of each session that combat serves to characters.
 * Neither context module can bind such a port without importing the other, so the bindings live
 * here, in the library that depends on every context.
 */
@Global()
@Module({})
export class ContextPortsModule {
  /**
   * The bindings over the `GameSystemsModule` that `PlayModule` configures; importing that same
   * dynamic module keeps one instance of each of its providers. `CombatModule` is a static module,
   * so importing it here shares its providers with `PlayModule` as well. `rulesLookups` replaces
   * the character rules lookups the registry serves.
   */
  static forRoot(gameSystems: DynamicModule, rulesLookups?: CharacterRulesLookups): DynamicModule {
    return {
      module: ContextPortsModule,
      imports: [gameSystems, CombatModule],
      providers: [
        // A class that serves one port extends it, so the alias hands out the same instance.
        { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders },
        { provide: CombatantRemoval, useExisting: CombatantRemover },
        { provide: SessionEncounters, useExisting: CombatSessionEncounters },
        // The registry serves every system port, so each port gets its own delegating adapter.
        { provide: CharactersSystemSource, useClass: RegistryCharactersSystemSource },
        { provide: CombatSystemSource, useClass: RegistryCombatSystemSource },
        { provide: ChecksSystemSource, useClass: RegistryChecksSystemSource },
        { provide: NarrativeSystemSource, useClass: RegistryNarrativeSystemSource },
        { provide: RulesSystemSource, useClass: RegistryRulesSystemSource },
        rulesLookups
          ? { provide: CharacterRulesLookups, useValue: rulesLookups }
          : { provide: CharacterRulesLookups, useClass: RegistryCharacterRulesLookups }
      ],
      exports: [
        AdvancementProviders,
        CombatantRemoval,
        SessionEncounters,
        CharactersSystemSource,
        CombatSystemSource,
        ChecksSystemSource,
        NarrativeSystemSource,
        RulesSystemSource,
        CharacterRulesLookups
      ]
    };
  }
}
