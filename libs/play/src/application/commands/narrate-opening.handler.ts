import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { logOpeningFailed } from './lifecycle-entries';
import { NarrateOpeningCommand } from './narrate-opening.command';
import { RecordSessionOpeningCommand } from './record-session-opening.command';

/**
 * The opening of the internal GM: the engine's opening operations around the GM's run. It begins
 * the opening (`BeginSessionOpeningCommand`), has the session's GM narrate it from the brief, and
 * records the narration (`RecordSessionOpeningCommand`); a narration or a record that fails logs
 * `session_opening_failed` and is rethrown. An external GM drives the same two commands itself.
 */
@CommandHandler(NarrateOpeningCommand)
export class NarrateOpeningHandler implements ICommandHandler<NarrateOpeningCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, openingKind }: NarrateOpeningCommand): Promise<Narration> {
    const { commandBus } = this;
    const gm = this.runtimes.gmOf(session);
    const brief = await commandBus.execute(new BeginSessionOpeningCommand(session, openingKind));

    try {
      const narration = await gm.runLifecycle(brief);

      return await commandBus.execute(
        new RecordSessionOpeningCommand(session, openingKind, narration)
      );
    } catch (error) {
      logOpeningFailed(this.eventLog, session.sessionId, openingKind, error);
      throw error;
    }
  }
}
