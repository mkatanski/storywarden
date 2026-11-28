import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { rollDice } from '../../domain/dice';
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

/** The dice tools. They roll from the seed alone, so they use no service and no session. */
@Injectable()
export class DiceTools {
  @Tool({
    name: 'roll_dice',
    description: 'Roll deterministic dice using a provided seed.',
    input: rollDiceInput,
    output: rollDiceOutput
  })
  rollDice({
    notation,
    seed
  }: z.output<typeof rollDiceInput>): Promise<z.output<typeof rollDiceOutput>> {
    return promiseTry(() => rollDice(notation, seed));
  }
}
