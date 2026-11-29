import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { CompleteGmTurnCommand } from './complete-gm-turn.command';
import { FailGmTurnCommand } from './fail-gm-turn.command';
import { PlayTurnCommand } from './play-turn.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';

/**
 * The GM turn of the internal GM: the engine's turn operations around the GM's run. It begins the
 * turn (`BeginGmTurnCommand`), has the session's GM narrate from the brief with the turn in
 * progress, so every tool event carries it, and completes the turn with the narration
 * (`CompleteGmTurnCommand`). A GM run that fails marks the turn failed (`FailGmTurnCommand`) and is
 * rethrown; the begin and the completion fail the turn themselves when they fail after it started.
 * An external GM drives the same three commands itself.
 */
@CommandHandler(PlayTurnCommand)
export class PlayTurnHandler implements ICommandHandler<PlayTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, input }: PlayTurnCommand): Promise<Narration> {
    const { commandBus } = this;
    const gm = this.runtimes.gmOf(session);
    const { turn, brief } = await commandBus.execute(new BeginGmTurnCommand(session, input));
    let narration: string;

    try {
      narration = await gm.runTurn(brief, turn);
    } catch (error) {
      return await rethrowAfterCleanup(error, () =>
        commandBus.execute(new FailGmTurnCommand(session, turn.turnId))
      );
    }

    return await commandBus.execute(new CompleteGmTurnCommand(session, narration));
  }
}
