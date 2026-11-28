import { Module } from '@nestjs/common';
import { EventLogRepository } from './application/ports/event-log.repository';
import { ExplanationRepository } from './application/ports/explanation.repository';
import { TurnRepository } from './application/ports/turn.repository';
import { SqliteEventLogRepository } from './infrastructure/persistence/sqlite-event-log.repository';
import { SqliteExplanationRepository } from './infrastructure/persistence/sqlite-explanation.repository';
import { SqliteTurnRepository } from './infrastructure/persistence/sqlite-turn.repository';

/**
 * The audit context: the event log, the turns and the turn explanations of every session, on the
 * connection `DatabaseModule` provides.
 */
@Module({
  providers: [
    { provide: EventLogRepository, useClass: SqliteEventLogRepository },
    { provide: TurnRepository, useClass: SqliteTurnRepository },
    { provide: ExplanationRepository, useClass: SqliteExplanationRepository }
  ],
  exports: [EventLogRepository, TurnRepository, ExplanationRepository]
})
export class AuditModule {}
