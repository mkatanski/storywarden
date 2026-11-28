import type { GameDb } from '../database/database';
import { SqliteTransactionRunner } from '../database/sqlite-transaction-runner';
import { TransactionRunner, type SyncWork } from '../database/transaction-runner';
import { gameDatabaseOn } from './game-databases';

/** The transaction runner `DatabaseModule` provides, on a connection a spec opened itself. */
export function transactionRunnerOn(connection: GameDb): TransactionRunner {
  return new SqliteTransactionRunner(gameDatabaseOn(connection));
}

/** A transaction runner that runs the work as it is, for specs whose writes go to fakes. */
export class PassThroughTransactionRunner extends TransactionRunner {
  override run<T>(work: SyncWork<T>): T {
    return work();
  }
}
