import path from 'node:path';
import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  CharacterRulesLookups,
  CharactersModule,
  CombatantRemoval,
  type CharactersSystem
} from '@storywarden/characters';
import {
  CharactersPortsModule,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource,
  type StaticCharacterRules
} from '@storywarden/characters/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { BuiltInAdvancementProviders } from '../infrastructure/built-in-advancement-providers';

/** Combat implements the port; no character of these specs is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];

/**
 * `CharactersModule` on the buses of `CqrsModule` and a database file in `dataDir`, which is also
 * the data directory of the sheet files, over one loaded system module, the given rules lookups
 * (or static ones over `rules`) and the built-in advancement providers. The module is initialized, so the buses know the
 * handlers; `published` collects every event the handlers publish. `closeCharactersModules`
 * closes it.
 */
export async function openCharactersModule(input: {
  dataDir: string;
  system: CharactersSystem;
  rules?: StaticCharacterRules;
  /** Replaces the lookups `rules` would give, such as the ones the registry serves. */
  rulesLookups?: CharacterRulesLookups;
}) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The root module's buses: `CharactersModule`'s handlers register on them.
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({
        useFactory: () => new DatabaseOptions(path.join(input.dataDir, 'game.sqlite'))
      }),
      CharactersModule,
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(input.system),
        advancementProviders: new BuiltInAdvancementProviders(),
        rulesLookups: input.rulesLookups ?? new StaticCharacterRulesLookups(input.rules),
        combatantRemoval: new NoCombatants()
      })
    ]
  }).compile();
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  openModules.push(moduleRef);

  const published: IEvent[] = [];
  moduleRef.get(EventBus).subscribe((event) => {
    published.push(event);
  });

  return {
    moduleRef,
    db: moduleRef.get<GameDatabase>(GameDatabase).connection,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    published
  };
}

/** Closes every module `openCharactersModule` opened. */
export async function closeCharactersModules(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
}
