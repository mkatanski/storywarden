import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { toErrorMessage } from '@storywarden/shared/util';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { FailSessionOpeningCommand } from './fail-session-opening.command';
import { NarrateOpeningCommand } from './narrate-opening.command';
import { RecordSessionOpeningCommand } from './record-session-opening.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';

/**
 * The opening of the internal GM: the engine's opening operations around the GM's run. It begins
 * the opening (`BeginSessionOpeningCommand`), has the session's GM narrate it from the brief, and
 * records the narration (`RecordSessionOpeningCommand`). A tool that writes, which the GM calls
 * while it narrates, runs in an implicit turn, which the record or the failure ends. A narration
 * or a record that fails fails the opening (`FailSessionOpeningCommand`, which logs
 * `session_opening_failed`) as best-effort cleanup, and is rethrown. An external GM drives the same
 * commands itself.
 */
@CommandHandler(NarrateOpeningCommand)
export class NarrateOpeningHandler implements ICommandHandler<NarrateOpeningCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, openingKind }: NarrateOpeningCommand): Promise<Narration> {
    const { commandBus } = this;
    const gm = this.runtimes.gmOf(session);
    const brief = await commandBus.execute(new BeginSessionOpeningCommand(session, openingKind));

    try {
      const narration = await gm.runLifecycle(brief);

      return await commandBus.execute(new RecordSessionOpeningCommand(session, narration));
    } catch (error) {
      return await rethrowAfterCleanup(error, () =>
        commandBus.execute(new FailSessionOpeningCommand(session, toErrorMessage(error)))
      );
    }
  }
}
