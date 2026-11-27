import path from 'node:path';
import {
  createDatabase,
  runInTransaction,
  runMigrations,
  type GameDb,
  type TransactionRunner
} from '#infra/db/database.js';
import { ActorsModule } from '#domains/actors/index.js';
import { AuditModule } from '#domains/audit/index.js';
import { CadenceModule } from '#domains/cadence/index.js';
import {
  CampaignModule,
  CampaignStudioModule,
  type CampaignStudioScope
} from '#domains/campaign/index.js';
import { NarrativeModule } from '#domains/narrative/index.js';
import { RulesModule } from '#domains/rules/index.js';

/**
 * The app scope: the database, its transaction runner, the database file and its directory, and
 * the app-scope module of each domain, which hold every repository on the database. One process
 * opens one app scope on a database file and shares it; whoever opened it closes it.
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

  /** Builds the app-scope modules on an open, migrated database; `AppScope.open` opens one. */
  constructor(db: GameDb, dataFile: string) {
    this.db = db;
    this.dataFile = dataFile;
    this.dataDir = path.dirname(dataFile);
    this.transaction = (work) => runInTransaction(db, work);
    this.audit = new AuditModule(db);
    this.rules = new RulesModule(db);
    this.actors = new ActorsModule(db);
    this.cadence = new CadenceModule(db);
    this.campaign = new CampaignModule(db);
    this.narrative = new NarrativeModule(db);
  }

  /**
   * Opens and migrates the database at `dataFile`, then builds the app scope on it. This is the
   * only side effect any scope construction has. When a migration fails, the database is closed
   * again before the error is rethrown.
   */
  static open(dataFile: string): AppScope {
    const db = createDatabase(dataFile);

    try {
      runMigrations(db);
    } catch (error) {
      db.close();
      throw error;
    }

    return new AppScope(db, dataFile);
  }

  /**
   * Builds the campaign studio module on this scope. It needs a campaign id and a draft generator,
   * not the pinned system module, so it stands apart from `CampaignScope`.
   */
  createCampaignStudio(scope: CampaignStudioScope): CampaignStudioModule {
    return new CampaignStudioModule(scope, this.campaign);
  }

  /** Closes the database connection; closing it again does nothing. */
  close(): void {
    if (this.db.open) {
      this.db.close();
    }
  }
}
