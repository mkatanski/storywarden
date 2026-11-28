import {
  Global,
  Module,
  type DynamicModule,
  type FactoryProvider,
  type ModuleMetadata
} from '@nestjs/common';
import { DatabaseOptions } from './database-options';
import { GameDatabase } from './game-database';
import { SqliteGameDatabase } from './sqlite-game-database';
import { SqliteTransactionRunner } from './sqlite-transaction-runner';
import { TransactionRunner } from './transaction-runner';

/** The options of `DatabaseModule`, built by a factory from other providers. */
export type DatabaseModuleAsyncOptions = Pick<
  FactoryProvider<DatabaseOptions>,
  'useFactory' | 'inject'
> &
  Pick<ModuleMetadata, 'imports'>;

/**
 * The game database: one connection per application context, opened and migrated at bootstrap
 * and closed when the context closes, and the transaction runner on it. Global, so every SQLite
 * adapter injects `GameDatabase` and `TransactionRunner` without importing this module.
 */
@Global()
@Module({})
export class DatabaseModule {
  /** Opens the database at the file the factory returns, once the providers it injects exist. */
  static forRootAsync({
    imports = [],
    useFactory,
    inject
  }: DatabaseModuleAsyncOptions): DynamicModule {
    return {
      module: DatabaseModule,
      imports,
      providers: [
        { provide: DatabaseOptions, useFactory, inject },
        {
          provide: GameDatabase,
          useFactory: (options: DatabaseOptions) => SqliteGameDatabase.open(options.file),
          inject: [DatabaseOptions]
        },
        { provide: TransactionRunner, useClass: SqliteTransactionRunner }
      ],
      exports: [DatabaseOptions, GameDatabase, TransactionRunner]
    };
  }
}
