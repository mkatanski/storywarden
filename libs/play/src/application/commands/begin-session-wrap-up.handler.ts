import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import { toErrorMessage } from '@storywarden/shared/util';
import { buildGmLifecycleBrief, type GmBrief } from '../live-session/gm/gm-brief';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import {
  BeginSessionWrapUpCommand,
  type BegunSessionWrapUp
} from './begin-session-wrap-up.command';
import { logWrapUpFailed } from './lifecycle-entries';

/**
 * Begins the wrap-up as a turn change: answers `already_ended` for a closed session; otherwise logs
 * `session_wrap_up_started`, builds the wrap-up's GM context and its brief, and keeps the wrap-up
 * as the session's begun step. A brief that cannot be built logs `session_wrap_up_failed`, ends the
 * session in the campaigns context and answers `wrap_up_failed`, with no step begun, because a
 * wrap-up ends its session whether or not it succeeds. The wrap-up runs outside any turn, so its
 * entries carry none.
 */
@CommandHandler(BeginSessionWrapUpCommand)
export class BeginSessionWrapUpHandler implements ICommandHandler<BeginSessionWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session }: BeginSessionWrapUpCommand): Promise<BegunSessionWrapUp> {
    return this.turnChanges.beginning(session, async (): Promise<BegunSessionWrapUp> => {
      const { sessionId } = session;
      const { status, recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));

      if (status === 'closed') {
        return { kind: 'already_ended' };
      }

      this.eventLog.append(
        sessionId,
        'session_wrap_up_started',
        {},
        { visibility: 'public', turn: undefined }
      );

      let brief: GmBrief;

      try {
        brief = buildGmLifecycleBrief(
          await this.queryBus.execute(
            new GetLifecycleContextQuery(session, { recap, lifecycleKind: 'session_wrap_up' })
          )
        );
      } catch (error) {
        return await this.endWithoutWrapUp(session, toErrorMessage(error));
      }

      this.runtimes.setLifecycleStep(session, { kind: 'session_wrap_up' });

      return { kind: 'begun', brief };
    });
  }

  /** Logs the wrap-up's failure and ends the session, which a wrap-up ends either way. */
  private async endWithoutWrapUp(
    session: SessionContext,
    message: string
  ): Promise<BegunSessionWrapUp> {
    logWrapUpFailed(this.eventLog, session.sessionId, message);
    await this.commandBus.execute(new EndSessionCommand(session));

    return { kind: 'wrap_up_failed', message };
  }
}
