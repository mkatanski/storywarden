import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { promiseTry } from '../../core/promise-try.js';
import type { NarrativeConsequenceRow } from '../../db/repositories/narrative-consequence-repository.js';
import type { NarrativeThreadRow } from '../../db/repositories/narrative-thread-repository.js';
import type { RelationshipStateRow } from '../../db/repositories/relationship-state-repository.js';
import type { ToolContext } from '../context.js';
import { defineTool } from '../define-tool.js';
import { nonEmptyStringInputSchema, stringOrNumberIdInputSchema } from '../schemas.js';
import { persistNarrativeInfluence } from '../support/narrative-influence.js';
import { aggregateRuntimeEventVisibility } from '../support/runtime-events.js';
import { narrativeInfluenceExplanationSchema } from './schemas.js';

type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

function findNarrativeStateById(ctx: ToolContext, stateId: string): NarrativeStateRow | null {
  const snapshot = ctx.narrativeStateService.listNarrativeState();

  return (
    snapshot.relationships.find((row) => row.id === stateId) ??
    snapshot.consequences.find((row) => row.id === stateId) ??
    snapshot.threads.find((row) => row.id === stateId) ??
    null
  );
}

export const recordNarrativeInfluenceTool = defineTool({
  name: 'record_narrative_influence',
  description: 'Record a narrative influence explanation linked to the current turn.',
  input: z
    .object({
      stateIds: z.array(stringOrNumberIdInputSchema).min(1),
      outcomeEventId: z.number().int().optional(),
      summary: nonEmptyStringInputSchema
    })
    .strict(),
  output: narrativeInfluenceExplanationSchema,
  isAvailable: (ctx) => ctx.turnContextAvailable,
  handler: ({ stateIds, outcomeEventId, summary }, ctx) =>
    promiseTry(() =>
      ctx.transaction(() => {
        const metadata = ctx.getEventMetadata();

        if (!metadata) {
          throw new Error('record_narrative_influence requires turn metadata');
        }

        const states = stateIds.map((stateId) => {
          const row = findNarrativeStateById(ctx, stateId);

          if (!row) {
            throw new Error(`Narrative state not found: ${stateId}`);
          }

          return row;
        });
        const visibility = aggregateRuntimeEventVisibility(states.map((state) => state.visibility));
        const explanationRef = randomUUID();

        if (outcomeEventId === undefined) {
          const pendingRecord = ctx.pendingNarrativeInfluences.enqueue({
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            summary
          });

          return { ...pendingRecord, eventId: null, outcomeEventId: null };
        }

        const explanation = persistNarrativeInfluence(
          ctx,
          {
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            decisionKind: 'narrative_influence',
            summary,
            createdAt: new Date().toISOString()
          },
          outcomeEventId,
          metadata
        );

        return { ...explanation, decisionKind: 'narrative_influence' as const };
      })
    )
});
