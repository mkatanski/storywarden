import { DatabaseOptions } from '@storywarden/core/database';
import { SqliteGameDatabase, transactionRunnerOn } from '@storywarden/core/testing';
import {
  SqliteEventLogRepository,
  SqliteExplanationRepository,
  SqliteTurnRepository
} from '@storywarden/audit/testing';
import { SqliteRulesRepository } from '@storywarden/rules/testing';
import { createCharacterProviders } from '@storywarden/characters/testing';
import { ChecksService } from '@storywarden/checks';
import { CheckLookup } from '@storywarden/checks/testing';
import { CombatantRemover, CombatService } from '@storywarden/combat';
import {
  CombatProjector,
  SqliteCombatStateRepository,
  SqliteProgressionRepository
} from '@storywarden/combat/testing';
import {
  BuiltInAdvancementProviders,
  RegistryCharactersSystemSource,
  RegistryChecksSystemSource,
  RegistryCombatSystemSource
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

  const combatState = new SqliteCombatStateRepository(database);
  const characters = createCharacterProviders({
    database,
    databaseOptions,
    transaction,
    eventLog,
    rules,
    systems: new RegistryCharactersSystemSource(systems),
    advancementProviders,
    combatantRemoval: new CombatantRemover(combatState)
  });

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
    characters,
    combatService: new CombatService(
      new SqliteProgressionRepository(database),
      combatState,
      new CombatProjector(combatState),
      eventLog,
      new RegistryCombatSystemSource(systems),
      characters.characterScope,
      characters.characterEffectExpiry,
      characters.recoveryService,
      transaction
    ),
    checksService: new ChecksService(
      new CheckLookup(new RegistryChecksSystemSource(systems), characters.subjectSheets)
    )
  });
}
