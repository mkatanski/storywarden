import { Injectable } from '@nestjs/common';
import { runInTransaction } from './database';
import { DrizzleDatabase, type DrizzleDb } from './drizzle-database';
import { TransactionRunner, type SyncWork } from './transaction-runner';

/**
 * The transaction runner `DatabaseModule` provides: a transaction on the connection under the
 * Drizzle client (`runInTransaction`), so the Drizzle adapters' queries and the remaining raw SQL
 * run inside it alike, and a nested run becomes a savepoint. Not Drizzle's own `db.transaction`,
 * whose queries must go through the `tx` handle it passes. The type rejects async work, and
 * `runInTransaction` rolls back work forced through a cast that returns a promise.
 *
 * A transaction that is not nested begins immediate. The TUI and the MCP server can write the same
 * file: a deferred transaction that read before the other process committed fails at its first
 * write with "database is locked" at once, because SQLite does not wait the busy timeout for an
 * outdated snapshot, while an immediate one waits up to the busy timeout for the write lock when it
 * begins, and then reads what the other process committed.
 */
@Injectable()
export class DrizzleTransactionRunner extends TransactionRunner {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override run<T>(work: SyncWork<T>): T {
    return runInTransaction(this.db, work, 'immediate');
  }
}
