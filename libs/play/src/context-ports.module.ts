import { Global, Module, type DynamicModule } from '@nestjs/common';
import { GameDatabase } from '@storywarden/core/database';
import {
  AdvancementProviders,
  CharactersSystemSource,
  CombatantRemoval
} from '@storywarden/characters';
import { CadenceModule } from '@storywarden/combat';
import {
  BuiltInAdvancementProviders,
  RegistryCharactersSystemSource,
  RegistryNarrativeSystemSource
} from '@storywarden/game-systems';
import { NarrativeSystemSource } from '@storywarden/narrative';

/**
 * The bindings of the ports that point up the dependency graph: a port one context owns and a
 * context that depends on it implements, such as the advancement providers and the system
 * definitions `game-systems` serves, and the combatant removal combat serves to characters.
 * Neither context module can bind such a port without importing the other, so the bindings live
 * here, in the library that depends on every context.
 */
@Global()
@Module({})
export class ContextPortsModule {
  /**
   * The bindings over the `GameSystemsModule` that `PlayModule` configures; importing that same
   * dynamic module keeps one instance of each of its providers.
   */
  static forRoot(gameSystems: DynamicModule): DynamicModule {
    return {
      module: ContextPortsModule,
      imports: [gameSystems],
      providers: [
        // A class that serves one port extends it, so the alias hands out the same instance.
        { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders },
        // The registry serves every system port, so each port gets its own delegating adapter.
        { provide: CharactersSystemSource, useClass: RegistryCharactersSystemSource },
        { provide: NarrativeSystemSource, useClass: RegistryNarrativeSystemSource },
        {
          provide: CombatantRemoval,
          // Stopgap until combat is a Nest module (SW-81), which replaces this factory with
          // `useExisting: CombatantRemover`: combat's remover, built on the shared connection as
          // the app scope builds combat's repositories.
          useFactory: (database: GameDatabase) =>
            new CadenceModule(database.connection).combatantRemover,
          inject: [GameDatabase]
        }
      ],
      exports: [
        AdvancementProviders,
        CharactersSystemSource,
        NarrativeSystemSource,
        CombatantRemoval
      ]
    };
  }
}
