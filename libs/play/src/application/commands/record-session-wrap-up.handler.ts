import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import { assertSessionOpen } from '../../domain/session-progress';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import {
  RecordSessionWrapUpCommand,
  type SessionWrappedUp
} from './record-session-wrap-up.command';

/**
 * Records the begun wrap-up as a turn change that ends it: refuses a session that ended since the
 * wrap-up began, logs `session_wrap_up_completed` with the narration, without a turn, ends the
 * session in the campaigns context, then ends the begun step.
 */
@CommandHandler(RecordSessionWrapUpCommand)
export class RecordSessionWrapUpHandler implements ICommandHandler<RecordSessionWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, narration }: RecordSessionWrapUpCommand): Promise<SessionWrappedUp> {
    return this.turnChanges.endingStep(session, 'session_wrap_up', async () => {
      const { sessionId } = session;
      const { status } = await this.queryBus.execute(new GetSessionQuery(sessionId));

      assertSessionOpen(status, sessionId);
      this.eventLog.append(
        sessionId,
        'session_wrap_up_completed',
        { text: narration },
        { visibility: 'public', turn: undefined }
      );
      await this.commandBus.execute(new EndSessionCommand(session));
      this.runtimes.setLifecycleStep(session, undefined);

      return { kind: 'wrapped_up', wrapUp: { text: narration } };
    });
  }
}
