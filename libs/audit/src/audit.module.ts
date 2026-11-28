import { Module } from '@nestjs/common';
import { EventLogRepository } from './application/ports/event-log.repository';
import { ExplanationRepository } from './application/ports/explanation.repository';
import { TurnRepository } from './application/ports/turn.repository';
import { DrizzleEventLogRepository } from './infrastructure/persistence/drizzle-event-log.repository';
import { DrizzleExplanationRepository } from './infrastructure/persistence/drizzle-explanation.repository';
import { DrizzleTurnRepository } from './infrastructure/persistence/drizzle-turn.repository';

/**
 * The audit context: the event log, the turns and the turn explanations of every session, on the
 * Drizzle client `DatabaseModule` provides.
 */
@Module({
  providers: [
    { provide: EventLogRepository, useClass: DrizzleEventLogRepository },
    { provide: TurnRepository, useClass: DrizzleTurnRepository },
    { provide: ExplanationRepository, useClass: DrizzleExplanationRepository }
  ],
  exports: [EventLogRepository, TurnRepository, ExplanationRepository]
})
export class AuditModule {}
