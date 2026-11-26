import * as z from 'zod';
import { promiseTry } from '../../core/promise-try.js';
import { defineTool } from '../define-tool.js';
import { nonEmptyStringInputSchema, stringOrNumberIdInputSchema } from '../schemas.js';
import { narrativeRefRowSchema, narrativeRegisterRefKindSchema } from './schemas.js';

export const registerNarrativeRefTool = defineTool({
  name: 'register_narrative_ref',
  description: 'Register or refresh a narrative reference for the active campaign.',
  input: z
    .object({
      refKind: narrativeRegisterRefKindSchema,
      refId: stringOrNumberIdInputSchema,
      displayName: nonEmptyStringInputSchema,
      metadata: z.record(z.string(), z.unknown()).optional()
    })
    .strict(),
  output: narrativeRefRowSchema,
  handler: ({ refKind, refId, displayName, metadata }, ctx) =>
    promiseTry(() =>
      ctx.transaction(() => {
        const result = ctx.narrativeStateService.registerNarrativeRef({
          refKind,
          refId,
          displayName,
          ...(metadata ? { metadata } : {})
        });

        ctx.eventLog.append(
          ctx.sessionId,
          'narrative_ref_registered',
          {
            refKind: result.refKind,
            refId: result.refId,
            displayName: result.displayName,
            status: result.status,
            metadata: metadata ?? {}
          },
          'owner_audit',
          ctx.getEventMetadata()
        );

        return result;
      })
    )
});
