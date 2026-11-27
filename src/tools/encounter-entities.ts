import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema
} from './schemas.js';

const instantiatedEncounterEntitySchema = z.object({
  id: z.string().min(1),
  encounterId: z.string().min(1),
  blueprintRef: packScopedRefOutputSchema,
  displayName: z.string().min(1),
  summary: z.array(z.string()),
  sideKey: z.string().min(1).optional(),
  moduleState: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'removed']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
});

export const encounterEntityTools: readonly DefinedTool[] = [
  defineTool({
    name: 'instantiate_encounter_entity',
    description: 'Instantiate a creature blueprint into a light encounter entity.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      blueprintRef: packScopedRefInputSchema,
      displayNameOverride: nonEmptyStringInputSchema.optional(),
      sideKey: nonEmptyStringInputSchema.optional()
    }),
    output: instantiatedEncounterEntitySchema,
    handler: ({ encounterId, blueprintRef, displayNameOverride, sideKey }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const { entity } = ctx.entityInstantiation.instantiate({
            encounterId,
            blueprintRef,
            ...(displayNameOverride ? { displayNameOverride } : {}),
            ...(sideKey ? { sideKey } : {})
          });

          ctx.eventLog.append(
            ctx.sessionId,
            'encounter_entity_instantiated',
            {
              entityId: entity.id,
              encounterId: entity.encounterId,
              blueprintRef: entity.blueprintRef,
              displayName: entity.displayName,
              summary: entity.summary,
              ...(entity.sideKey ? { sideKey: entity.sideKey } : {})
            },
            'public',
            metadata
          );

          return entity;
        })
      )
  }),
  defineTool({
    name: 'remove_encounter_entity',
    description:
      'Remove an encounter entity and clean up combatant membership and live subject state.',
    input: z.object({
      entityId: nonEmptyStringInputSchema,
      reasonCode: nonEmptyStringInputSchema
    }),
    output: z.object({
      entityId: z.string().min(1),
      removedCombatantIds: z.array(z.string().min(1))
    }),
    handler: ({ entityId, reasonCode }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const result = ctx.entityInstantiation.remove({ entityId, reasonCode });

          ctx.eventLog.append(
            ctx.sessionId,
            'encounter_entity_removed',
            { ...result, reasonCode },
            'public',
            metadata
          );

          return result;
        })
      )
  })
];
