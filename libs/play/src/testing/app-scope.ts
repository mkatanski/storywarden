import { DatabaseOptions } from '@storywarden/core/database';
import { SqliteGameDatabase, transactionRunnerOn } from '@storywarden/core/testing';
import {
  SqliteEventLogRepository,
  SqliteExplanationRepository,
  SqliteTurnRepository
} from '@storywarden/audit/testing';
import { SqliteRulesRepository } from '@storywarden/rules/testing';
import { createCharacterProviders } from '@storywarden/characters/testing';
import { CadenceModule } from '@storywarden/combat';
import {
  BuiltInAdvancementProviders,
  RegistryCharactersSystemSource
} from '@storywarden/game-systems';
import { createGameSystemRegistry } from '@storywarden/game-systems/testing';
import { AppScope } from '../application/scopes/app.scope';

/**
 * An app scope on a connection of its own to the database at `dataFile`, opened and migrated
 * without an application context, for specs that seed rows or check what the code under test
 * wrote. It builds the providers the context would bind, on that connection and the repository's
 * `systems/`. The spec closes it with `appScope.db.close()`.
 */
export function openAppScope(dataFile: string): AppScope {
  const database = SqliteGameDatabase.open(dataFile);
  const databaseOptions = new DatabaseOptions(dataFile);
  const transaction = transactionRunnerOn(database.connection);
  const eventLog = new SqliteEventLogRepository(database);
  const rules = new SqliteRulesRepository(database);
  const systems = createGameSystemRegistry();
  const advancementProviders = new BuiltInAdvancementProviders();

  return new AppScope({
    database,
    databaseOptions,
    transaction,
    eventLog,
    turns: new SqliteTurnRepository(database),
    explanations: new SqliteExplanationRepository(database),
    rules,
    systems,
    advancementProviders,
    characters: createCharacterProviders({
      database,
      databaseOptions,
      transaction,
      eventLog,
      rules,
      systems: new RegistryCharactersSystemSource(systems),
      advancementProviders,
      combatantRemoval: new CadenceModule(database.connection).combatantRemover
    })
  });
}
