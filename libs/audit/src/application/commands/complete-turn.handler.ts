import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { TurnRepository } from '../ports/turn.repository';
import { CompleteTurnCommand } from './complete-turn.command';

/**
 * Completes the turn. The repository checks that the turn is in progress and that each event it
 * names belongs to it, and writes, in one transaction of its own.
 */
@CommandHandler(CompleteTurnCommand)
export class CompleteTurnHandler implements ICommandHandler<CompleteTurnCommand> {
  constructor(private readonly turns: TurnRepository) {}

  // The turn id alone names the turn; the command carries the session as every command does.
  execute({ request }: CompleteTurnCommand): Promise<void> {
    return promiseTry(() => {
      this.turns.complete(request);
    });
  }
}
