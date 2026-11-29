import { CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import { buildGmLifecycleBrief, type GmBrief } from '../live-session/gm/gm-brief';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { logOpeningFailed } from './lifecycle-entries';
import { TurnChanges } from './turn-changes';

/**
 * Begins the opening as a turn change outside any turn: reads the session's recap, logs
 * `session_opening_started`, then builds the opening's GM context and its brief. A brief that
 * cannot be built logs `session_opening_failed` and is rethrown. The opening runs outside any turn,
 * so its entries carry none.
 */
@CommandHandler(BeginSessionOpeningCommand)
export class BeginSessionOpeningHandler implements ICommandHandler<BeginSessionOpeningCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, openingKind }: BeginSessionOpeningCommand): Promise<GmBrief> {
    return this.turnChanges.outsideTurns(session, async () => {
      const { sessionId } = session;
      const { recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));

      this.eventLog.append(
        sessionId,
        'session_opening_started',
        { openingKind },
        { visibility: 'public', turn: undefined }
      );

      try {
        return buildGmLifecycleBrief(
          await this.queryBus.execute(
            new GetLifecycleContextQuery(session, {
              recap,
              lifecycleKind: 'session_opening',
              openingKind
            })
          )
        );
      } catch (error) {
        logOpeningFailed(this.eventLog, sessionId, openingKind, error);
        throw error;
      }
    });
  }
}
