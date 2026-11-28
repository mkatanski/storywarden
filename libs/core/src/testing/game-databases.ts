import type { GameDb } from '../database/database';
import type { DrizzleDatabase } from '../database/drizzle-database';
import type { GameDatabase } from '../database/game-database';
import { SqliteDrizzleDatabase } from '../database/sqlite-drizzle-database';
import { SqliteGameDatabase } from '../database/sqlite-game-database';

/**
 * The game database `DatabaseModule` provides, on a connection a spec opened itself, for the
 * SQLite adapters a spec builds with `new`. The spec closes the connection.
 */
export function gameDatabaseOn(connection: GameDb): GameDatabase {
  return new SqliteGameDatabase(connection);
}

/**
 * The Drizzle client `DatabaseModule` provides, on a connection a spec opened itself, for the
 * Drizzle adapters a spec builds with `new`. The spec closes the connection.
 */
export function drizzleDatabaseOn(connection: GameDb): DrizzleDatabase {
  return new SqliteDrizzleDatabase(gameDatabaseOn(connection));
}
