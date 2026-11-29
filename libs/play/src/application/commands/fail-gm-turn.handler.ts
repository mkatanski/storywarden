import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { FailTurnCommand } from '@storywarden/audit';
import { DiscardNarrativeInfluencesCommand } from '@storywarden/narrative';
import { requireTurnInProgress } from '../../domain/active-turn';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { FailGmTurnCommand } from './fail-gm-turn.command';

/**
 * Fails the turn in progress, or only the turn the command names, as a turn change: it stops being
 * the session's turn, is marked failed with the player's input it logged, if it was begun, and its
 * pending narrative influences are discarded even when marking it failed fails.
 */
@CommandHandler(FailGmTurnCommand)
export class FailGmTurnHandler implements ICommandHandler<FailGmTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, turnId }: FailGmTurnCommand): Promise<void> {
    return this.turnChanges.run(session, async ({ turn }) => {
      const inProgress = requireTurnInProgress(turn, turnId);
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
