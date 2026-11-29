import { CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import { buildGmLifecycleBrief } from '../live-session/gm/gm-brief';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import {
  BeginSessionWrapUpCommand,
  type BegunSessionWrapUp
} from './begin-session-wrap-up.command';

/**
 * Begins the wrap-up as a turn change: answers `already_ended` for a closed session; otherwise
 * builds the wrap-up's GM context and its brief, then logs `session_wrap_up_started` and keeps the
 * wrap-up as the session's begun step. A brief that cannot be built rejects with nothing logged or
 * begun. The wrap-up runs outside any turn, so its entry carries none.
 */
@CommandHandler(BeginSessionWrapUpCommand)
export class BeginSessionWrapUpHandler implements ICommandHandler<BeginSessionWrapUpCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session }: BeginSessionWrapUpCommand): Promise<BegunSessionWrapUp> {
    return this.turnChanges.beginning(session, async () => {
      const { sessionId } = session;
      const { status, recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));

      if (status === 'closed') {
        return { kind: 'already_ended' };
      }

      const brief = buildGmLifecycleBrief(
        await this.queryBus.execute(
          new GetLifecycleContextQuery(session, { recap, lifecycleKind: 'session_wrap_up' })
        )
      );

      this.eventLog.append(
        sessionId,
        'session_wrap_up_started',
        {},
        { visibility: 'public', turn: undefined }
      );
      this.runtimes.setLifecycleStep(session, { kind: 'session_wrap_up' });

      return { kind: 'begun', brief };
    });
  }
}
