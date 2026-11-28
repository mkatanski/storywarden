import type { GameDb } from '../database/database';
import type { DrizzleDatabase } from '../database/drizzle-database';
import { SqliteDrizzleDatabase } from '../database/sqlite-drizzle-database';
import { SqliteGameDatabase } from '../database/sqlite-game-database';

/**
 * The Drizzle client `DatabaseModule` provides, on a connection a spec opened itself, for the
 * Drizzle adapters a spec builds with `new`. The spec closes the connection.
 */
export function drizzleDatabaseOn(connection: GameDb): DrizzleDatabase {
  return new SqliteDrizzleDatabase(new SqliteGameDatabase(connection));
}
