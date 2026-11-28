import { Injectable } from '@nestjs/common';
import { runInTransaction } from './database';
import { DrizzleDatabase, type DrizzleDb } from './drizzle-database';
import { TransactionRunner, type SyncWork } from './transaction-runner';

/**
 * The transaction runner `DatabaseModule` provides: a better-sqlite3 transaction on the connection
 * under the Drizzle client, so the Drizzle adapters' queries and the remaining raw SQL run inside
 * it alike, and a nested run becomes a savepoint. Not Drizzle's own `db.transaction`, whose queries
 * must go through the `tx` handle it passes.
 */
@Injectable()
export class DrizzleTransactionRunner extends TransactionRunner {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override run<T>(work: SyncWork<T>): T {
    return runInTransaction(this.db, () => {
      const result = work();

      // The type rejects async work. Work forced through a cast would commit at its first `await`
      // and run the rest outside the transaction, so its synchronous part is rolled back instead.
      if (result instanceof Promise) {
        throw new TypeError('Transaction work must be synchronous');
      }

      return result;
    });
  }
}
