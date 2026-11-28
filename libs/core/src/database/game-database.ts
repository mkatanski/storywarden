import type { GameDb } from './database';

/**
 * The process's one connection to the game database, open and migrated. `GameDb` is only a type,
 * so this abstract class is the token that `DatabaseModule` provides and every SQLite adapter
 * injects.
 */
export abstract class GameDatabase {
  abstract readonly connection: GameDb;
}
