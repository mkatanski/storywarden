import { CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import { toErrorMessage } from '@storywarden/shared/util';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import { NarrateOpeningCommand } from './narrate-opening.command';

/**
 * Logs `session_opening_started`, has the GM narrate the opening from the session's lifecycle
 * context, without turn metadata, then logs `session_briefing_generated` and
 * `session_opening_completed` with the narration; a failed narration logs `session_opening_failed`
 * and is rethrown.
 */
@CommandHandler(NarrateOpeningCommand)
export class NarrateOpeningHandler implements ICommandHandler<NarrateOpeningCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, openingKind }: NarrateOpeningCommand): Promise<Narration> {
    const { eventLog } = this;
    const { sessionId } = session;
    const runtime = this.runtimes.of(session);
    const { recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));

    eventLog.append(sessionId, 'session_opening_started', { openingKind });

    try {
      const prompt =
        openingKind === 'resume'
          ? 'Reconnect to the already-open session and brief the player before their next move.'
          : 'Open the next session of the campaign and set the immediate situation.';
      const text = await runtime.gm.runLifecycle(
        prompt,
        await this.queryBus.execute(
          new GetLifecycleContextQuery(session, {
            recap,
            lifecycleKind: 'session_opening',
            openingKind,
            playMode: runtime.playMode
          })
        )
      );

      eventLog.append(sessionId, 'session_briefing_generated', { openingKind, text });
      eventLog.append(sessionId, 'session_opening_completed', { openingKind, text });

      return { text };
    } catch (error) {
      eventLog.append(sessionId, 'session_opening_failed', {
        openingKind,
        message: toErrorMessage(error)
      });

      throw error;
    }
  }
}
