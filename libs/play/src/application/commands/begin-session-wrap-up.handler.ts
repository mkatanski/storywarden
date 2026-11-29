import { CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import { buildGmLifecycleBrief } from '../live-session/gm/gm-brief';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import {
  BeginSessionWrapUpCommand,
  type BegunSessionWrapUp
} from './begin-session-wrap-up.command';
import { logWrapUpFailed } from './lifecycle-entries';
import { TurnChanges } from './turn-changes';

/**
 * Begins the wrap-up as a turn change outside any turn: answers `already_ended` for a closed
 * session, otherwise logs `session_wrap_up_started`, then builds the wrap-up's GM context and its
 * brief. A brief that cannot be built logs `session_wrap_up_failed` and is rethrown. The wrap-up
 * runs outside any turn, so its entries carry none.
 */
@CommandHandler(BeginSessionWrapUpCommand)
export class BeginSessionWrapUpHandler implements ICommandHandler<BeginSessionWrapUpCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session }: BeginSessionWrapUpCommand): Promise<BegunSessionWrapUp> {
    return this.turnChanges.outsideTurns(session, async () => {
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

      try {
        const context = await this.queryBus.execute(
          new GetLifecycleContextQuery(session, { recap, lifecycleKind: 'session_wrap_up' })
        );

        return { kind: 'begun', brief: buildGmLifecycleBrief(context) };
      } catch (error) {
        logWrapUpFailed(this.eventLog, sessionId, error);
        throw error;
      }
    });
  }
}
