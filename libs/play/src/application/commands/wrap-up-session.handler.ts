import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import { toErrorMessage } from '@storywarden/shared/util';
import type { SessionEndResult } from '../api/views.types';
import type { GmSession } from '../live-session/gm/gm-session';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { logWrapUpFailed } from './lifecycle-entries';
import { RecordSessionWrapUpCommand } from './record-session-wrap-up.command';
import { WrapUpSessionCommand } from './wrap-up-session.command';

/**
 * The wrap-up of the internal GM: the engine's wrap-up operations around the GM's run. It resolves
 * `already_ended` for a closed session. Otherwise it begins the wrap-up
 * (`BeginSessionWrapUpCommand`), has the session's GM narrate it from the brief, and records the
 * narration, which ends the session (`RecordSessionWrapUpCommand`). A wrap-up that fails is
 * reported as data, a failed narration or record logged with `session_wrap_up_failed`, and the
 * session ends all the same. The narration runs before the end, so two handles that end one session
 * at the same moment both narrate, and the session closes once. An external GM drives the same two
 * commands itself.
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
    const { status } = await this.queryBus.execute(new GetSessionQuery(session.sessionId));

    if (status === 'closed') {
      return { kind: 'already_ended' };
    }

    try {
      return await this.wrapUp(session, gm);
    } catch (error) {
      await this.commandBus.execute(new EndSessionCommand(session));

      return { kind: 'wrap_up_failed', message: toErrorMessage(error) };
    }
  }

  private async wrapUp(session: SessionContext, gm: GmSession): Promise<SessionEndResult> {
    const { commandBus } = this;
    const begun = await commandBus.execute(new BeginSessionWrapUpCommand(session));

    if (begun.kind === 'already_ended') {
      return begun;
    }

    try {
      const narration = await gm.runLifecycle(begun.brief);

      return await commandBus.execute(new RecordSessionWrapUpCommand(session, narration));
    } catch (error) {
      logWrapUpFailed(this.eventLog, session.sessionId, error);
      throw error;
    }
  }
}
