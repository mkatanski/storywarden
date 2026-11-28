import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import {
  DatabaseOptions,
  GameDatabase,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import { ActorsModule } from '@storywarden/characters';
import { EventLogRepository, ExplanationRepository, TurnRepository } from '@storywarden/audit';
import { CadenceModule } from '@storywarden/combat';
import {
  CampaignModule,
  CampaignStudioModule,
  type CampaignStudioScope
} from '@storywarden/campaigns';
import { NarrativeModule } from '@storywarden/narrative';
import { RulesRepository } from '@storywarden/rules';

/** What the app scope takes from the application context: its providers and the database file. */
export type AppScopeProviders = {
  readonly database: GameDatabase;
  readonly transaction: TransactionRunner;
  readonly dataFile: string;
  readonly eventLog: EventLogRepository;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;
  readonly rules: RulesRepository;
};

/**
 * The app scope: the database connection, its transaction runner, the database file and its
 * directory, the providers of the context libraries that are Nest modules already, and the
 * app-scope module of each other domain, which hold every other repository on the connection. It
 * builds what is not a Nest provider yet on what the application context provides; the context
 * owns the connection, and closing the context closes it.
 */
export class AppScope {
  readonly db: GameDb;
  readonly dataFile: string;
  readonly dataDir: string;
  /** Runs work in one transaction on `db`; a field, because it is handed on as a scope input. */
  readonly transaction: TransactionRunner;
  readonly eventLog: EventLogRepository;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;
  readonly rules: RulesRepository;
  readonly actors: ActorsModule;
  readonly cadence: CadenceModule;
  readonly campaign: CampaignModule;
  readonly narrative: NarrativeModule;

  /** Builds the app-scope modules of the other domains on the connection the providers share. */
  constructor(providers: AppScopeProviders) {
    const db = providers.database.connection;

    this.db = db;
    this.dataFile = providers.dataFile;
    this.dataDir = path.dirname(providers.dataFile);
    this.transaction = providers.transaction;
    this.eventLog = providers.eventLog;
    this.turns = providers.turns;
    this.explanations = providers.explanations;
    this.rules = providers.rules;
    this.actors = new ActorsModule(db);
    this.cadence = new CadenceModule(db);
    this.campaign = new CampaignModule(db);
    this.narrative = new NarrativeModule(db);
  }

  /** The app scope on the providers and the database file of `app`. */
  static fromContext(app: INestApplicationContext): AppScope {
    return new AppScope({
      database: app.get<GameDatabase>(GameDatabase),
      transaction: app.get<TransactionRunner>(TransactionRunner),
      dataFile: app.get<DatabaseOptions>(DatabaseOptions).file,
      eventLog: app.get<EventLogRepository>(EventLogRepository),
      turns: app.get<TurnRepository>(TurnRepository),
      explanations: app.get<ExplanationRepository>(ExplanationRepository),
      rules: app.get<RulesRepository>(RulesRepository)
    });
  }

  /**
   * Builds the campaign studio module on this scope. It needs a campaign id and a draft generator,
   * not the pinned system module, so it stands apart from `CampaignScope`.
   */
  createCampaignStudio(scope: CampaignStudioScope): CampaignStudioModule {
    return new CampaignStudioModule(scope, this.campaign);
  }
}
