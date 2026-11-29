import { Module } from '@nestjs/common';
import { AbandonTurnsInProgressHandler } from './application/commands/abandon-turns-in-progress.handler';
import { CompleteTurnHandler } from './application/commands/complete-turn.handler';
import { FailTurnHandler } from './application/commands/fail-turn.handler';
import { RecordGmResponseHandler } from './application/commands/record-gm-response.handler';
import { StartTurnHandler } from './application/commands/start-turn.handler';
import { EventLogRepository } from './application/ports/event-log.repository';
import { ExplanationRepository } from './application/ports/explanation.repository';
import { TurnRepository } from './application/ports/turn.repository';
import { GetOwnerAuditHandler } from './application/queries/get-owner-audit.handler';
import { GetTurnExplanationHandler } from './application/queries/get-turn-explanation.handler';
import { DrizzleEventLogRepository } from './infrastructure/persistence/drizzle-event-log.repository';
import { DrizzleExplanationRepository } from './infrastructure/persistence/drizzle-explanation.repository';
import { DrizzleTurnRepository } from './infrastructure/persistence/drizzle-turn.repository';

/**
 * The audit context: the event log, the turns and the turn explanations of every session, on the
 * Drizzle client `DatabaseModule` provides. A turn starts, records its GM response, completes and
 * fails through commands, and so does abandoning the turns a stopped process left in progress; the
 * owner audit and a turn's explanation are queries, whose handlers
 * the buses of the root module's `CqrsModule` find here. Other contexts append to the event log and
 * store explanations through the exported ports, inside their own transactions.
 */
@Module({
  providers: [
    { provide: EventLogRepository, useClass: DrizzleEventLogRepository },
    { provide: TurnRepository, useClass: DrizzleTurnRepository },
    { provide: ExplanationRepository, useClass: DrizzleExplanationRepository },
    StartTurnHandler,
    RecordGmResponseHandler,
    CompleteTurnHandler,
    FailTurnHandler,
    AbandonTurnsInProgressHandler,
    GetOwnerAuditHandler,
    GetTurnExplanationHandler
  ],
  exports: [EventLogRepository, ExplanationRepository]
})
export class AuditModule {}
