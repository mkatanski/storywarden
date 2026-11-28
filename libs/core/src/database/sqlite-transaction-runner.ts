import { Injectable } from '@nestjs/common';
import { runInTransaction, type GameDb } from './database';
import { GameDatabase } from './game-database';
import { TransactionRunner, type SyncWork } from './transaction-runner';

/** The transaction runner on the better-sqlite3 connection, over `runInTransaction`. */
@Injectable()
export class SqliteTransactionRunner extends TransactionRunner {
  private readonly connection: GameDb;

  constructor(database: GameDatabase) {
    super();
    this.connection = database.connection;
  }

  override run<T>(work: SyncWork<T>): T {
    return runInTransaction(this.connection, work);
  }
}
