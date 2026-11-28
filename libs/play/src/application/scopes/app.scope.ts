import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import {
  DatabaseOptions,
  GameDatabase,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import { ActorsModule } from '@storywarden/characters';
import { AuditModule } from '@storywarden/audit';
import { CadenceModule } from '@storywarden/combat';
import {
  CampaignModule,
  CampaignStudioModule,
  type CampaignStudioScope
} from '@storywarden/campaigns';
import { NarrativeModule } from '@storywarden/narrative';
import { RulesModule } from '@storywarden/rules';

/**
 * The app scope: the database connection, its transaction runner, the database file and its
 * directory, and the app-scope module of each domain, which hold every repository on the
 * connection. It builds what is not a Nest provider yet on what the application context provides;
 * the context owns the connection, and closing the context closes it.
 */
export class AppScope {
  readonly db: GameDb;
  readonly dataFile: string;
  readonly dataDir: string;
  /** Runs work in one transaction on `db`; a field, because it is handed on as a scope input. */
  readonly transaction: TransactionRunner;
  readonly audit: AuditModule;
  readonly rules: RulesModule;
  readonly actors: ActorsModule;
  readonly cadence: CadenceModule;
  readonly campaign: CampaignModule;
  readonly narrative: NarrativeModule;

  /** Builds the app-scope modules on an open, migrated database at `dataFile`. */
  constructor(database: GameDatabase, transaction: TransactionRunner, dataFile: string) {
    const db = database.connection;

    this.db = db;
    this.dataFile = dataFile;
    this.dataDir = path.dirname(dataFile);
    this.transaction = transaction;
    this.audit = new AuditModule(db);
    this.rules = new RulesModule(db);
    this.actors = new ActorsModule(db);
    this.cadence = new CadenceModule(db);
    this.campaign = new CampaignModule(db);
    this.narrative = new NarrativeModule(db);
  }

  /** The app scope on the connection, the transaction runner and the database file of `app`. */
  static fromContext(app: INestApplicationContext): AppScope {
    return new AppScope(
      app.get<GameDatabase>(GameDatabase),
      app.get<TransactionRunner>(TransactionRunner),
      app.get<DatabaseOptions>(DatabaseOptions).file
    );
  }

  /**
   * Builds the campaign studio module on this scope. It needs a campaign id and a draft generator,
   * not the pinned system module, so it stands apart from `CampaignScope`.
   */
  createCampaignStudio(scope: CampaignStudioScope): CampaignStudioModule {
    return new CampaignStudioModule(scope, this.campaign);
  }
}
