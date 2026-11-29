import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { Narration } from '../api/views.types';
import {
  RecordSessionOpeningCommand,
  SESSION_OPENING_COMPLETED
} from './record-session-opening.command';
import { TurnChanges } from './turn-changes';

/**
 * Records the opening as a turn change outside any turn: logs `session_briefing_generated` and
 * `session_opening_completed` with the narration, in one transaction. The opening runs outside any
 * turn, so neither entry carries one.
 */
@CommandHandler(RecordSessionOpeningCommand)
export class RecordSessionOpeningHandler implements ICommandHandler<RecordSessionOpeningCommand> {
  constructor(
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, openingKind, narration }: RecordSessionOpeningCommand): Promise<Narration> {
    return this.turnChanges.outsideTurns(session, () =>
      promiseTry(() => {
        const { sessionId } = session;
        const payload = { openingKind, text: narration };
        const options = { visibility: 'public', turn: undefined } as const;

        this.transactions.run(() => {
          this.eventLog.append(sessionId, 'session_briefing_generated', payload, options);
          this.eventLog.append(sessionId, SESSION_OPENING_COMPLETED, payload, options);
        });

        return { text: narration };
      })
    );
  }
}
