import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { rollDice } from '#domains/resolution/index.js';
import { defineTool, type DefinedTool } from './define-tool.js';

export const diceTools: readonly DefinedTool[] = [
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
