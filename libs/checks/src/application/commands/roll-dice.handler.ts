import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { DiceExpression, type DiceRoll } from '../../domain/value-objects/dice-expression';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { RollDiceCommand } from './roll-dice.command';

/**
 * Rolls the notation from a seed it draws from `DiceSeeds`, and logs the roll, seed included, as
 * `dice_rolled` in the turn in progress when there is one. A free roll has no visibility of its
 * own, and the owner audits every one, so a reroll shows in `/audit`: the entry is `owner_audit`.
 * Notation that does not parse draws no seed and logs nothing. The one write is the audit append,
 * so it needs no transaction; the turn is read only at the append.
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

      this.eventLog.append(session.sessionId, 'dice_rolled', roll, {
        visibility: 'owner_audit',
        turn: session.turn
      });

      return roll;
    });
  }
}
