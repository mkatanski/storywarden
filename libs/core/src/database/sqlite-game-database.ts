import type { OnModuleDestroy } from '@nestjs/common';
import { createDatabase, type GameDb } from './database';
import { GameDatabase } from './game-database';
import { runMigrations } from './migration-runner';

/**
 * The connection `DatabaseModule` provides: opened and migrated when the application context
 * starts, and closed when it closes.
 */
export class SqliteGameDatabase extends GameDatabase implements OnModuleDestroy {
  /** Wraps an open, migrated connection; `open` opens one. */
  constructor(readonly connection: GameDb) {
    super();
  }

  /**
   * Opens the database at `file` (`:memory:` for an in-memory one) and applies the migrations it
   * lacks. When a migration fails, the connection is closed again before the error is rethrown.
   */
  static open(file: string): SqliteGameDatabase {
    const connection = createDatabase(file);

    try {
      runMigrations(connection);
    } catch (error) {
      connection.close();
      throw error;
    }

    return new SqliteGameDatabase(connection);
  }

  /** Closes the connection. A closed one stays closed, so closing the context twice is safe. */
  onModuleDestroy(): void {
    if (this.connection.isOpen) {
      this.connection.close();
    }
  }
}
