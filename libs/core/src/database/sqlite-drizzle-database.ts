import { Injectable } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { DrizzleDatabase, type DrizzleDb } from './drizzle-database';
import { GameDatabase } from './game-database';

/**
 * The Drizzle client `DatabaseModule` provides: Drizzle on the connection of `GameDatabase`, which
 * opens, migrates and closes it. Drizzle adds no connection and no pragmas of its own.
 */
@Injectable()
export class SqliteDrizzleDatabase extends DrizzleDatabase {
  readonly db: DrizzleDb;

  constructor(database: GameDatabase) {
    super();
    this.db = drizzle({ client: database.connection });
  }
}
