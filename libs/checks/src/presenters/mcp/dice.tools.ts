import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { DiceExpression } from '../../domain/value-objects/dice-expression';
import { Tool } from '@storywarden/core/mcp';

const rollDiceInput = z.object({
  notation: z.string(),
  seed: z.number().int()
});

const rollDiceOutput = z.object({
  notation: z.string(),
  rolls: z.array(z.number().int()),
  modifier: z.number().int(),
  total: z.number().int()
});

/**
 * The dice tools. A roll is a pure function of the notation and the seed, which reads and writes
 * nothing, so the tool asks the domain directly instead of dispatching a query or a command.
 */
@Injectable()
export class DiceTools {
  @Tool({
    name: 'roll_dice',
    description: 'Roll deterministic dice using a provided seed.',
    input: rollDiceInput,
    output: rollDiceOutput,
    readOnly: true
  })
  rollDice({
    notation,
    seed
  }: z.output<typeof rollDiceInput>): Promise<z.output<typeof rollDiceOutput>> {
    return promiseTry(() => DiceExpression.parse(notation).roll(seed));
  }
}
