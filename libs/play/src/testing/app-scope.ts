import { SqliteGameDatabase, transactionRunnerOn } from '@storywarden/core/testing';
import { AppScope } from '../application/scopes/app.scope';

/**
 * An app scope on a connection of its own to the database at `dataFile`, opened and migrated
 * without an application context, for specs that seed rows or check what the code under test
 * wrote. The spec closes it with `appScope.db.close()`.
 */
export function openAppScope(dataFile: string): AppScope {
  const database = SqliteGameDatabase.open(dataFile);

  return new AppScope(database, transactionRunnerOn(database.connection), dataFile);
}
