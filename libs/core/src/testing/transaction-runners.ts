import type { GameDb } from '../database/database';
import { DrizzleTransactionRunner } from '../database/drizzle-transaction-runner';
import { TransactionRunner, type SyncWork } from '../database/transaction-runner';
import { drizzleDatabaseOn } from './game-databases';

/** The transaction runner `DatabaseModule` provides, on a connection a spec opened itself. */
export function transactionRunnerOn(connection: GameDb): TransactionRunner {
  return new DrizzleTransactionRunner(drizzleDatabaseOn(connection));
}

/** A transaction runner that runs the work as it is, for specs whose writes go to fakes. */
export class PassThroughTransactionRunner extends TransactionRunner {
  override run<T>(work: SyncWork<T>): T {
    return work();
  }
}
