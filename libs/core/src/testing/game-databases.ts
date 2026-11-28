import type { GameDb } from '../database/database';
import type { GameDatabase } from '../database/game-database';
import { SqliteGameDatabase } from '../database/sqlite-game-database';

/**
 * The game database `DatabaseModule` provides, on a connection a spec opened itself, for the
 * SQLite adapters a spec builds with `new`. The spec closes the connection.
 */
export function gameDatabaseOn(connection: GameDb): GameDatabase {
  return new SqliteGameDatabase(connection);
}
