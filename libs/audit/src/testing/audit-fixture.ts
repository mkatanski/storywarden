import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  createDatabase,
  runMigrations,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  seedSession,
  transactionRunnerOn
} from '@storywarden/core/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { AbandonTurnsInProgressHandler } from '../application/commands/abandon-turns-in-progress.handler';
import { CompleteTurnHandler } from '../application/commands/complete-turn.handler';
import { FailTurnHandler } from '../application/commands/fail-turn.handler';
import { RecordGmResponseHandler } from '../application/commands/record-gm-response.handler';
import { StartTurnHandler } from '../application/commands/start-turn.handler';
import { EventLogRepository } from '../application/ports/event-log.repository';
import { ExplanationRepository } from '../application/ports/explanation.repository';
import { TurnRepository } from '../application/ports/turn.repository';
import { GetOwnerAuditHandler } from '../application/queries/get-owner-audit.handler';
import { GetTurnExplanationHandler } from '../application/queries/get-turn-explanation.handler';
import { DrizzleEventLogRepository } from '../infrastructure/persistence/drizzle-event-log.repository';
import { DrizzleExplanationRepository } from '../infrastructure/persistence/drizzle-explanation.repository';
import { DrizzleTurnRepository } from '../infrastructure/persistence/drizzle-turn.repository';

/** The audit context of a spec, on an initialized testing module. */
export type AuditFixture = {
  moduleRef: TestingModule;
  /** The in-memory database, for a spec that changes a row the handlers read. */
  db: GameDb;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** The repositories the handlers read and write, on one in-memory database of their own. */
  eventLog: DrizzleEventLogRepository;
  turns: DrizzleTurnRepository;
  explanations: DrizzleExplanationRepository;
  /** A session of a campaign on that database, whose active policy version is 1. */
  session: SessionContext;
  /** A session of another campaign on the same database. */
  otherSession: SessionContext;
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/**
 * The audit handlers on the buses of `CqrsModule`, over the Drizzle repositories on a fresh
 * in-memory database that holds two campaigns with a session each. The module is initialized, so
 * the buses know the handlers; `closeAudit` closes it.
 */
export async function openAudit(): Promise<AuditFixture> {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const turns = new DrizzleTurnRepository(drizzle);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      StartTurnHandler,
      RecordGmResponseHandler,
      CompleteTurnHandler,
      FailTurnHandler,
      AbandonTurnsInProgressHandler,
      GetOwnerAuditHandler,
      GetTurnExplanationHandler,
      { provide: TransactionRunner, useValue: transactionRunnerOn(db) },
      { provide: EventLogRepository, useValue: eventLog },
      { provide: TurnRepository, useValue: turns },
      { provide: ExplanationRepository, useValue: explanations }
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
  // A campaign has at most one open session, so each session gets a campaign of its own.
  const sessionOfNewCampaign = (): SessionContext => {
    const campaignId = seedCampaign(db, {
      systemModuleId: system.systemModuleId,
      systemModuleVersion: system.systemModuleVersion
    });

    return { campaignId, system, sessionId: seedSession(db, { campaignId }) };
  };

  return {
    moduleRef,
    db,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    eventLog,
    turns,
    explanations,
    session: sessionOfNewCampaign(),
    otherSession: sessionOfNewCampaign()
  };
}

/**
 * Closes every testing module `openAudit` opened, and the databases under their repositories;
 * specs call it after each test.
 */
export async function closeAudit(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
