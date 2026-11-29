import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand } from '@storywarden/campaigns';
import {
  RecordSessionWrapUpCommand,
  type SessionWrappedUp
} from './record-session-wrap-up.command';
import { TurnChanges } from './turn-changes';

/**
 * Records the wrap-up as a turn change outside any turn: logs `session_wrap_up_completed` with the
 * narration, without a turn, then ends the session in the campaigns context, which closes an open
 * session once.
 */
@CommandHandler(RecordSessionWrapUpCommand)
export class RecordSessionWrapUpHandler implements ICommandHandler<RecordSessionWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly eventLog: EventLogRepository,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, narration }: RecordSessionWrapUpCommand): Promise<SessionWrappedUp> {
    return this.turnChanges.outsideTurns(session, async () => {
      this.eventLog.append(
        session.sessionId,
        'session_wrap_up_completed',
        { text: narration },
        { visibility: 'public', turn: undefined }
      );
      await this.commandBus.execute(new EndSessionCommand(session));

      return { kind: 'wrapped_up', wrapUp: { text: narration } };
    });
  }
}
