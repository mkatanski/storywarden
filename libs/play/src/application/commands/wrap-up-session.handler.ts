import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { toErrorMessage } from '@storywarden/shared/util';
import type { SessionEndResult } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { FailSessionWrapUpCommand } from './fail-session-wrap-up.command';
import { RecordSessionWrapUpCommand } from './record-session-wrap-up.command';
import { WrapUpSessionCommand } from './wrap-up-session.command';

/**
 * The wrap-up of the internal GM: the engine's wrap-up operations around the GM's run. It begins
 * the wrap-up (`BeginSessionWrapUpCommand`), which answers `already_ended` for a closed session and
 * `wrap_up_failed`, with the session ended, when the brief cannot be built. Otherwise it has the
 * session's GM narrate it from the brief and records the narration, which ends the session
 * (`RecordSessionWrapUpCommand`). A tool that writes, which the GM calls while it narrates, such as
 * a combat change, runs in an implicit turn, which the record or the failure ends first. A
 * narration or a record that fails fails the wrap-up (`FailSessionWrapUpCommand`, which logs
 * `session_wrap_up_failed` and ends the session all the same) and is reported as data. So the
 * session closes whether or not the wrap-up succeeds. An external GM drives the same commands
 * itself.
 */
@CommandHandler(WrapUpSessionCommand)
export class WrapUpSessionHandler implements ICommandHandler<WrapUpSessionCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session }: WrapUpSessionCommand): Promise<SessionEndResult> {
    const { commandBus } = this;
    const gm = this.runtimes.gmOf(session);
    const begun = await commandBus.execute(new BeginSessionWrapUpCommand(session));

    if (begun.kind !== 'begun') {
      return begun;
    }

    try {
      const narration = await gm.runLifecycle(begun.brief);

      return await commandBus.execute(new RecordSessionWrapUpCommand(session, narration));
    } catch (error) {
      const message = toErrorMessage(error);

      await commandBus.execute(new FailSessionWrapUpCommand(session, message));

      return { kind: 'wrap_up_failed', message };
    }
  }
}
