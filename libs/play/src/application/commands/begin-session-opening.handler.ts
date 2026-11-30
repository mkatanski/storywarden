import { CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import { toErrorMessage } from '@storywarden/shared/util';
import { assertSessionOpen } from '../../domain/session-progress';
import { buildGmLifecycleBrief, type GmBrief } from '../live-session/gm/gm-brief';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { logOpeningFailed } from './lifecycle-entries';

/**
 * Begins the opening as a turn change: reads the session's recap, refuses a session that ended
 * (`SessionEndedError`, before anything is logged), logs `session_opening_started`,
 * builds the opening's GM context and its brief, and keeps the opening, of its kind, as the
 * session's begun step. A brief that cannot be built logs `session_opening_failed` and rejects,
 * with no step begun. The opening runs outside any turn, so its entries carry none.
 */
@CommandHandler(BeginSessionOpeningCommand)
export class BeginSessionOpeningHandler implements ICommandHandler<BeginSessionOpeningCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, openingKind }: BeginSessionOpeningCommand): Promise<GmBrief> {
    return this.turnChanges.beginning(session, async () => {
      const { sessionId } = session;
      const { recap, status } = await this.queryBus.execute(new GetSessionQuery(sessionId));

      assertSessionOpen(status, sessionId);

      this.eventLog.append(
        sessionId,
        'session_opening_started',
        { openingKind },
        { visibility: 'public', turn: undefined }
      );

      try {
        const brief = buildGmLifecycleBrief(
          await this.queryBus.execute(
            new GetLifecycleContextQuery(session, {
              recap,
              lifecycleKind: 'session_opening',
              openingKind
            })
          )
        );

        this.runtimes.setLifecycleStep(session, { kind: 'session_opening', openingKind });

        return brief;
      } catch (error) {
        logOpeningFailed(this.eventLog, sessionId, openingKind, toErrorMessage(error));
        throw error;
      }
    });
  }
}
