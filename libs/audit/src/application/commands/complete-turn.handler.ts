import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { TurnRepository } from '../ports/turn.repository';
import { CompleteTurnCommand } from './complete-turn.command';

/**
 * Completes the turn. The repository checks that the turn is in progress and that both events
 * belong to it, and writes, in one transaction of its own.
 */
@CommandHandler(CompleteTurnCommand)
export class CompleteTurnHandler implements ICommandHandler<CompleteTurnCommand> {
  constructor(private readonly turns: TurnRepository) {}

  execute({ request }: CompleteTurnCommand): Promise<void> {
    return promiseTry(() => {
      this.turns.complete(request);
    });
  }
}
