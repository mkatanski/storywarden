import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { RollDiceCommand } from '../../application/commands/roll-dice.command';
import { DICE_LIMITS_TEXT, type DiceRoll } from '../../domain/value-objects/dice-expression';
import { Tool } from '@storywarden/core/mcp';

const rollDiceInput = z.object({
  notation: z.string()
});

const rollDiceOutput = z.object({
  notation: z.string(),
  seed: z.number().int(),
  rolls: z.array(z.number().int()),
  modifier: z.number().int(),
  total: z.number().int()
});

/**
 * What the GM sees of a roll. The version of the algorithm that rolled it stays in the stored
 * roll, which the owner audit lists.
 */
function shownRoll({
  notation,
  seed,
  rolls,
  modifier,
  total
}: DiceRoll): z.output<typeof rollDiceOutput> {
  return { notation, seed, rolls, modifier, total };
}

/**
 * The dice tools. A roll takes no seed: its command draws one from the engine's seed source and
 * logs the roll in the session's turn, so the tool writes, and an external GM's call outside a
 * turn opens an implicit one.
 */
@Injectable()
export class DiceTools {
  constructor(private readonly commandBus: CommandBus) {}

  @Tool({
    name: 'roll_dice',
    // The limits come from the domain, so the description and the refusal cannot drift apart.
    description:
      'Roll dice in NdM notation with an optional flat modifier, such as 2d6+1; spaces around ' +
      `the sign are allowed, as in 2d6 + 1. It takes ${DICE_LIMITS_TEXT}. Storywarden draws the ` +
      'seed and logs the roll.',
    input: rollDiceInput,
    output: rollDiceOutput
  })
  async rollDice(
    { notation }: z.output<typeof rollDiceInput>,
    session: SessionContext
  ): Promise<z.output<typeof rollDiceOutput>> {
    return shownRoll(await this.commandBus.execute(new RollDiceCommand(session, notation)));
  }
}
