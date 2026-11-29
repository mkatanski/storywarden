import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import type { GameDb } from './database';

/** The Drizzle client on the game database's connection, as `drizzle({ client })` returns it. */
export type DrizzleDb = NodeSQLiteDatabase & { readonly $client: GameDb };

/**
 * The Drizzle client on the process's one connection to the game database, the one `GameDatabase`
 * holds. `DrizzleDb` is only a type, so this abstract class is the token that `DatabaseModule`
 * provides and every Drizzle adapter injects. Queries on it run inside whatever transaction the
 * connection has open, so adapters take no transaction handle.
 */
export abstract class DrizzleDatabase {
  abstract readonly db: DrizzleDb;
}
