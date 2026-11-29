import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand } from '@storywarden/campaigns';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { FailSessionWrapUpCommand } from './fail-session-wrap-up.command';

/**
 * Fails the begun wrap-up as a turn change that ends it: logs `session_wrap_up_failed` with the
 * reason, without a turn, ends the step even when the entry cannot be written, then ends the
 * session in the campaigns context, which closes an open session once.
 */
@CommandHandler(FailSessionWrapUpCommand)
export class FailSessionWrapUpHandler implements ICommandHandler<FailSessionWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, reason }: FailSessionWrapUpCommand): Promise<void> {
    return this.turnChanges.endingStep(session, 'session_wrap_up', async () => {
      try {
        this.eventLog.append(
          session.sessionId,
          'session_wrap_up_failed',
          { message: reason },
          { visibility: 'public', turn: undefined }
        );
      } finally {
        this.runtimes.setLifecycleStep(session, undefined);
      }

      await this.commandBus.execute(new EndSessionCommand(session));
    });
  }
}
