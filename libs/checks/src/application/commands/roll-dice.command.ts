import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { DiceRoll } from '../../domain/value-objects/dice-expression';

/**
 * Roll the dice of `notation` in the session, from a seed the engine draws, and log the roll in the
 * session's event log.
 */
export class RollDiceCommand extends Command<DiceRoll> {
  constructor(
    readonly session: SessionContext,
    readonly notation: string
  ) {
    super();
  }
}
