import type { GameDb } from '../database/database';
import { SqliteGameDatabase } from '../database/sqlite-game-database';
import { SqliteTransactionRunner } from '../database/sqlite-transaction-runner';
import { TransactionRunner, type SyncWork } from '../database/transaction-runner';

/** The transaction runner `DatabaseModule` provides, on a connection a spec opened itself. */
export function transactionRunnerOn(connection: GameDb): TransactionRunner {
  return new SqliteTransactionRunner(new SqliteGameDatabase(connection));
}

/** A transaction runner that runs the work as it is, for specs whose writes go to fakes. */
export class PassThroughTransactionRunner extends TransactionRunner {
  override run<T>(work: SyncWork<T>): T {
    return work();
  }
}
