import * as z from 'zod';
import { promiseTry } from '../core/promise-try.js';
import { rollDice } from '../engine/dice.js';
import { defineTool, type Tool } from './define-tool.js';

export const diceTools: readonly Tool[] = [
  defineTool({
    name: 'roll_dice',
    description: 'Roll deterministic dice using a provided seed.',
    input: z.object({
      notation: z.string(),
      seed: z.number().int()
    }),
    output: z.object({
      notation: z.string(),
      rolls: z.array(z.number().int()),
      modifier: z.number().int(),
      total: z.number().int()
    }),
    handler: ({ notation, seed }) => promiseTry(() => rollDice(notation, seed))
  })
];
