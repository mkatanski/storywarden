import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import {
  RecordSessionOpeningCommand,
  SESSION_OPENING_COMPLETED
} from './record-session-opening.command';

/**
 * Records the begun opening as a turn change that ends it: logs `session_briefing_generated` and
 * `session_opening_completed` with the opening's kind and the narration, in one transaction, then
 * ends the begun step. The opening runs outside any turn, so neither entry carries one.
 */
@CommandHandler(RecordSessionOpeningCommand)
export class RecordSessionOpeningHandler implements ICommandHandler<RecordSessionOpeningCommand> {
  constructor(
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, narration }: RecordSessionOpeningCommand): Promise<Narration> {
    return this.turnChanges.endingStep(session, 'session_opening', ({ openingKind }) =>
      promiseTry(() => {
        const { sessionId } = session;
        const payload = { openingKind, text: narration };
        const options = { visibility: 'public', turn: undefined } as const;

        this.transactions.run(() => {
          this.eventLog.append(sessionId, 'session_briefing_generated', payload, options);
          this.eventLog.append(sessionId, SESSION_OPENING_COMPLETED, payload, options);
        });
        this.runtimes.setLifecycleStep(session, undefined);

        return { text: narration };
      })
    );
  }
}
