import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { DICE_ROLLED, EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { DiceExpression, type DiceRoll } from '../../domain/value-objects/dice-expression';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { RollDiceCommand } from './roll-dice.command';

/**
 * Rolls the notation from a seed it draws from `DiceSeeds`, and logs the roll as `dice_rolled`,
 * with the seed and its `rollAlgorithm`, which together reproduce its dice, in the turn in progress
 * when there is one. A free roll has no visibility of its own: the GM decides what of it the story
 * shows, so its entry is `owner_audit`, and the owner audit lists it, as every roll, so a reroll
 * shows in `/audit`. Notation that does not parse draws no seed and logs nothing. The one write is
 * the audit append, so it needs no transaction; the turn is read only at the append.
 */
@CommandHandler(RollDiceCommand)
export class RollDiceHandler implements ICommandHandler<RollDiceCommand> {
  constructor(
    private readonly diceSeeds: DiceSeeds,
    private readonly eventLog: EventLogRepository
  ) {}

  execute({ session, notation }: RollDiceCommand): Promise<DiceRoll> {
    return promiseTry(() => {
      const roll = DiceExpression.parse(notation).roll(this.diceSeeds.next());

      this.eventLog.append(session.sessionId, DICE_ROLLED, roll, {
        visibility: 'owner_audit',
        turn: session.turn
      });

      return roll;
    });
  }
}
