import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema
} from './schemas.js';
import { refreshCharacterProjection } from './support/runtime-events.js';
import { assertScopedCollectionOwner } from './support/scope.js';

const grantedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  source: z.string().min(1)
});

const preparedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  preparedAt: z.string().min(1)
});

const powerInputSchema = z.object({
  owner: runtimeSubjectRefInputSchema,
  powerRef: packScopedRefInputSchema
});

export const powerTools: readonly DefinedTool[] = [
  defineTool({
    name: 'list_power_state',
    description: 'List granted and prepared power state for one runtime subject.',
    input: z.object({
      owner: runtimeSubjectRefInputSchema
    }),
    output: z.object({
      granted: z.array(grantedPowerStateSchema),
      prepared: z.array(preparedPowerStateSchema)
    }),
    handler: ({ owner }, ctx) =>
      promiseTry(() =>
        ctx.ownedRuntimeCollections.listPowerState(assertScopedCollectionOwner(ctx, owner))
      )
  }),
  defineTool({
    name: 'prepare_power',
    description: 'Persist prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: preparedPowerStateSchema,
    handler: ({ owner, powerRef }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const prepared = ctx.ownedRuntimeCollections.preparePower({
            owner: assertScopedCollectionOwner(ctx, owner),
            powerRef
          });

          ctx.eventLog.append(
            ctx.sessionId,
            'power_prepared',
            {
              owner: prepared.owner,
              powerRef: prepared.powerRef
            },
            'public',
            metadata
          );
          refreshCharacterProjection(ctx, prepared.owner.id, 'power_prepared');

          return prepared;
        })
      )
  }),
  defineTool({
    name: 'unprepare_power',
    description: 'Remove prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: z.object({
      ok: z.literal(true)
    }),
    handler: ({ owner, powerRef }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const scopedOwner = assertScopedCollectionOwner(ctx, owner);

          ctx.ownedRuntimeCollections.unpreparePower({ owner: scopedOwner, powerRef });
          ctx.eventLog.append(
            ctx.sessionId,
            'power_unprepared',
            {
              owner: scopedOwner,
              powerRef
            },
            'public',
            metadata
          );
          refreshCharacterProjection(ctx, scopedOwner.id, 'power_unprepared');

          return { ok: true as const };
        })
      )
  })
];
