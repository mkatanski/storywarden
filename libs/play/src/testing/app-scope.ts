import { DatabaseOptions } from '@storywarden/core/database';
import { SqliteGameDatabase, transactionRunnerOn } from '@storywarden/core/testing';
import {
  SqliteEventLogRepository,
  SqliteExplanationRepository,
  SqliteTurnRepository
} from '@storywarden/audit/testing';
import { SqliteRulesRepository } from '@storywarden/rules/testing';
import { BuiltInAdvancementProviders } from '@storywarden/game-systems';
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

  return new AppScope({
    database,
    databaseOptions: new DatabaseOptions(dataFile),
    transaction: transactionRunnerOn(database.connection),
    eventLog: new SqliteEventLogRepository(database),
    turns: new SqliteTurnRepository(database),
    explanations: new SqliteExplanationRepository(database),
    rules: new SqliteRulesRepository(database),
    systems: createGameSystemRegistry(),
    advancementProviders: new BuiltInAdvancementProviders()
  });
}
