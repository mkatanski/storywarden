import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { TurnRepository } from '../ports/turn.repository';
import { FailTurnCommand } from './fail-turn.command';

/**
 * Fails the turn. The repository checks that the turn is in progress and that each recorded event
 * belongs to it, and writes, in one transaction of its own.
 */
@CommandHandler(FailTurnCommand)
export class FailTurnHandler implements ICommandHandler<FailTurnCommand> {
  constructor(private readonly turns: TurnRepository) {}

  // The turn id alone names the turn; the command carries the session as every command does.
  execute({ request }: FailTurnCommand): Promise<void> {
    return promiseTry(() => {
      this.turns.fail(request);
    });
  }
}
