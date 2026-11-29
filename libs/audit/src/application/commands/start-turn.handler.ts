import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { StartedTurn } from '../../domain/turn.types';
import { TurnRepository } from '../ports/turn.repository';
import { StartTurnCommand } from './start-turn.command';

/**
 * Starts the turn. The repository checks that the session exists and is open and that the policy
 * version is active, and numbers the turn in one transaction of its own, so two turns started at
 * once never share a number.
 */
@CommandHandler(StartTurnCommand)
export class StartTurnHandler implements ICommandHandler<StartTurnCommand> {
  constructor(private readonly turns: TurnRepository) {}

  execute({ session, policyVersionId }: StartTurnCommand): Promise<StartedTurn> {
    return promiseTry(() => this.turns.start({ sessionId: session.sessionId, policyVersionId }));
  }
}
