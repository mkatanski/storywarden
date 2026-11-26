import * as z from 'zod';
import { promiseTry } from '../core/promise-try.js';
import { defineTool, type Tool } from './define-tool.js';
import { characterSummaryOutputSchema, nonEmptyStringInputSchema } from './schemas.js';
import { appendCharacterStateReconciledEvent } from './support/runtime-events.js';
import { assertScopedCharacter } from './support/scope.js';

export const characterTools: readonly Tool[] = [
  defineTool({
    name: 'list_characters',
    description: 'List character summaries for the active campaign.',
    input: z.object({}),
    output: z.object({
      characters: z.array(characterSummaryOutputSchema)
    }),
    handler: (_input, ctx) => promiseTry(() => ({ characters: ctx.listScopedCharacterSummaries() }))
  }),
  defineTool({
    name: 'export_character_yaml',
    description: 'Write the current character sheet to a campaign YAML file.',
    input: z.object({
      characterId: nonEmptyStringInputSchema
    }),
    output: z.object({
      filePath: z.string().min(1)
    }),
    handler: ({ characterId }, ctx) =>
      promiseTry(() => {
        assertScopedCharacter(ctx, characterId);

        return ctx.characterService.exportCharacter({ campaignId: ctx.campaignId, characterId });
      })
  }),
  defineTool({
    name: 'reload_character_yaml',
    description: 'Reload a character sheet from its exported YAML file.',
    input: z.object({
      characterId: nonEmptyStringInputSchema
    }),
    output: z.object({
      ok: z.literal(true)
    }),
    handler: ({ characterId }, ctx) =>
      promiseTry(() => {
        assertScopedCharacter(ctx, characterId);
        ctx.transaction(() => {
          const { reconciliation } = ctx.characterService.reloadCharacter({
            campaignId: ctx.campaignId,
            characterId
          });

          appendCharacterStateReconciledEvent(ctx, { characterId, reconciliation });
        });

        return { ok: true as const };
      })
  })
];
