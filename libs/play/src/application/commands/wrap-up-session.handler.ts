import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import { toErrorMessage } from '@storywarden/shared/util';
import type { Narration, SessionEndResult } from '../api/views.types';
import type { GmSession } from '../live-session/gm/gm-session';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { GetLifecycleContextQuery } from '../queries/get-lifecycle-context.query';
import { WrapUpSessionCommand } from './wrap-up-session.command';

/**
 * Resolves `already_ended` for a closed session. Otherwise logs `session_wrap_up_started`, has the
 * GM narrate the wrap-up from the session's lifecycle context, and logs
 * `session_wrap_up_completed`, or `session_wrap_up_failed` and reports the failure as data, all
 * outside any GM turn and so without turn metadata; then ends the session in the campaigns
 * context. The narration runs before the end, so two handles that end one session at the same
 * moment both narrate, and the session closes once.
 */
@CommandHandler(WrapUpSessionCommand)
export class WrapUpSessionHandler implements ICommandHandler<WrapUpSessionCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session }: WrapUpSessionCommand): Promise<SessionEndResult> {
    const gm = this.runtimes.gmOf(session);
    const { status, recap } = await this.queryBus.execute(new GetSessionQuery(session.sessionId));

    if (status === 'closed') {
      return { kind: 'already_ended' };
    }

    let result: SessionEndResult;

    try {
      result = { kind: 'wrapped_up', wrapUp: await this.narrateWrapUp(session, gm, recap) };
    } catch (error) {
      result = { kind: 'wrap_up_failed', message: toErrorMessage(error) };
    }

    await this.commandBus.execute(new EndSessionCommand(session));

    return result;
  }

  private async narrateWrapUp(
    session: SessionContext,
    gm: GmSession,
    recap: string
  ): Promise<Narration> {
    const { eventLog } = this;
    const { sessionId } = session;

    eventLog.append(
      sessionId,
      'session_wrap_up_started',
      {},
      { visibility: 'public', turn: undefined }
    );

    try {
      const text = await gm.runLifecycle(
        'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
        await this.queryBus.execute(
          new GetLifecycleContextQuery(session, {
            recap,
            lifecycleKind: 'session_wrap_up'
          })
        )
      );

      eventLog.append(
        sessionId,
        'session_wrap_up_completed',
        { text },
        { visibility: 'public', turn: undefined }
      );

      return { text };
    } catch (error) {
      eventLog.append(
        sessionId,
        'session_wrap_up_failed',
        { message: toErrorMessage(error) },
        { visibility: 'public', turn: undefined }
      );

      throw error;
    }
  }
}
