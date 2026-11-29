import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { FailTurnCommand } from '@storywarden/audit';
import { DiscardNarrativeInfluencesCommand } from '@storywarden/narrative';
import { requireTurnInProgress } from '../../domain/active-turn';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { FailGmTurnCommand } from './fail-gm-turn.command';
import { TurnChanges } from './turn-changes';

/**
 * Fails the turn in progress as a turn change: it stops being the session's turn, is marked failed
 * with the player's input it logged, if it was begun, and its pending narrative influences are
 * discarded even when marking it failed fails.
 */
@CommandHandler(FailGmTurnCommand)
export class FailGmTurnHandler implements ICommandHandler<FailGmTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session }: FailGmTurnCommand): Promise<void> {
    return this.turnChanges.run(session, async (active) => {
      const inProgress = requireTurnInProgress(active);
      const id = inProgress.turn.turnId;
      const playerInputEventId = inProgress.kind === 'begun' ? inProgress.playerInputEventId : null;

      this.runtimes.setActiveTurn(session, undefined);

      try {
        await this.commandBus.execute(new FailTurnCommand(session, { id, playerInputEventId }));
      } finally {
        await this.commandBus.execute(new DiscardNarrativeInfluencesCommand(session, id));
      }
    });
  }
}
