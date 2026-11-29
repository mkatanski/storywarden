import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { FailSessionOpeningCommand } from './fail-session-opening.command';

/**
 * Fails the begun opening as a turn change that ends it: logs `session_opening_failed` with the
 * opening's kind and the reason, without a turn, and ends the step even when the entry cannot be
 * written, so a failed opening never holds up the session.
 */
@CommandHandler(FailSessionOpeningCommand)
export class FailSessionOpeningHandler implements ICommandHandler<FailSessionOpeningCommand> {
  constructor(
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, reason }: FailSessionOpeningCommand): Promise<void> {
    return this.turnChanges.endingStep(session, 'session_opening', ({ openingKind }) =>
      promiseTry(() => {
        try {
          this.eventLog.append(
            session.sessionId,
            'session_opening_failed',
            { openingKind, message: reason },
            { visibility: 'public', turn: undefined }
          );
        } finally {
          this.runtimes.setLifecycleStep(session, undefined);
        }
      })
    );
  }
}
