import type { GameDb } from './database';

/**
 * The process's one connection to the game database, open and migrated. `GameDb` is only a type,
 * so this abstract class is the token that `DatabaseModule` provides; the Drizzle client every
 * adapter injects runs on its connection.
 */
export abstract class GameDatabase {
  abstract readonly connection: GameDb;
}
