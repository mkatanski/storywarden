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
import { CampaignModule } from '#domains/campaign/index.js';
import { NarrativeModule } from '#domains/narrative/index.js';
import { RulesModule } from '#domains/rules/index.js';

/**
 * The app scope: the database, its transaction runner, the database file and its directory, and
 * the app-scope module of each domain, which hold every repository on the database. One process
 * opens one storage on a database file and shares it; whoever opened it closes `db`.
 */
export type Storage = {
  db: GameDb;
  dataFile: string;
  dataDir: string;
  transaction: TransactionRunner;
  audit: AuditModule;
  rules: RulesModule;
  actors: ActorsModule;
  cadence: CadenceModule;
  campaign: CampaignModule;
  narrative: NarrativeModule;
};

/**
 * Opens and migrates the database at `dataFile` and builds the app-scope modules on it. This is
 * the only side effect any runtime construction has.
 */
export function openStorage(dataFile: string): Storage {
  const db = createDatabase(dataFile);

  runMigrations(db);

  return {
    db,
    dataFile,
    dataDir: path.dirname(dataFile),
    transaction: (work) => runInTransaction(db, work),
    audit: new AuditModule(db),
    rules: new RulesModule(db),
    actors: new ActorsModule(db),
    cadence: new CadenceModule(db),
    campaign: new CampaignModule(db),
    narrative: new NarrativeModule(db)
  };
}
