import { Injectable } from '@nestjs/common';
import { runInTransaction } from './database';
import { DrizzleDatabase, type DrizzleDb } from './drizzle-database';
import { TransactionRunner, type SyncWork } from './transaction-runner';

/**
 * The transaction runner `DatabaseModule` provides: a transaction on the connection under the
 * Drizzle client (`runInTransaction`), so the Drizzle adapters' queries and the remaining raw SQL
 * run inside it alike, and a nested run becomes a savepoint. Not Drizzle's own `db.transaction`,
 * whose queries must go through the `tx` handle it passes. The type rejects async work, and
 * `runInTransaction` rolls back work forced through a cast that returns a promise. A transaction
 * that is not nested begins immediate, `runInTransaction`'s default, so a command that reads before
 * it writes waits for another process's write lock instead of failing.
 */
@Injectable()
export class DrizzleTransactionRunner extends TransactionRunner {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override run<T>(work: SyncWork<T>): T {
    return runInTransaction(this.db, work);
  }
}
