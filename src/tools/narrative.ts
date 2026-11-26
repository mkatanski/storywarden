import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { visibilitySchema } from '../audit/types.js';
import { promiseTry } from '../core/promise-try.js';
import type { NarrativeConsequenceRow } from '../db/repositories/narrative-consequence-repository.js';
import type { NarrativeThreadRow } from '../db/repositories/narrative-thread-repository.js';
import type { RelationshipStateRow } from '../db/repositories/relationship-state-repository.js';
import { narrativeRefKindSchema } from '../narrative-state/types.js';
import type { ToolContext } from './context.js';
import { assertToolOutput, defineTool, type Tool } from './define-tool.js';
import { nonEmptyStringInputSchema, stringOrNumberIdInputSchema } from './schemas.js';
import { persistNarrativeInfluence } from './support/narrative-influence.js';
import { aggregateRuntimeEventVisibility } from './support/runtime-events.js';

const narrativeRegisterRefKindSchema = z.enum(['npc', 'location']);
const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);
const narrativeScopeSchema = z.enum(['scene', 'session', 'campaign']);
const narrativeStateTypeSchema = z.enum(['relationship', 'consequence', 'thread']);
const narrativeThreadNextStatusSchema = z.enum(['open', 'advanced']);
const narrativeTerminalStatusSchema = z.enum(['retired', 'superseded', 'resolved', 'closed']);

const narrativeRefRowSchema = z
  .object({
    campaignId: z.string().min(1),
    refKind: narrativeRegisterRefKindSchema,
    refId: z.string().min(1),
    displayName: z.string().min(1),
    status: z.enum(['active', 'retired']),
    metadataJson: z.string(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();

const relationshipStateRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    sourceRefKind: narrativeRefKindSchema,
    sourceRefId: z.string().min(1),
    targetRefKind: narrativeRefKindSchema,
    targetRefId: z.string().min(1),
    summary: z.string().min(1),
    visibility: visibilitySchema,
    promotion: narrativePromotionSchema,
    status: z.enum(['active', 'retired', 'superseded']),
    strengthValue: z.number().nullable(),
    rankKey: z.string().min(1).nullable(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();

const narrativeConsequenceRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    subjectRefKind: narrativeRefKindSchema.nullable(),
    subjectRefId: z.string().min(1).nullable(),
    targetRefKind: narrativeRefKindSchema.nullable(),
    targetRefId: z.string().min(1).nullable(),
    scope: narrativeScopeSchema,
    summary: z.string().min(1),
    detailJson: z.string(),
    visibility: visibilitySchema,
    promotion: narrativePromotionSchema,
    status: z.enum(['active', 'resolved', 'superseded', 'retired']),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();

const narrativeThreadRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    title: z.string().min(1),
    subjectRefKind: narrativeRefKindSchema.nullable(),
    subjectRefId: z.string().min(1).nullable(),
    targetRefKind: narrativeRefKindSchema.nullable(),
    targetRefId: z.string().min(1).nullable(),
    summary: z.string().min(1),
    visibility: visibilitySchema,
    promotion: narrativePromotionSchema,
    status: z.enum(['open', 'advanced', 'resolved', 'closed', 'superseded']),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();

const narrativeStateRowSchema = z.union([
  relationshipStateRowSchema,
  narrativeConsequenceRowSchema,
  narrativeThreadRowSchema
]);

/** `{ row }`, the same shape `resolve_narrative_state` uses for its row (spec IBC 1). */
const promoteNarrativeStateOutputSchema = z.object({ row: narrativeStateRowSchema }).strict();

const resolveNarrativeStateOutputSchema = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: z.string().min(1),
    fromStatus: z.string().min(1),
    toStatus: narrativeTerminalStatusSchema,
    reasonCode: z.string().min(1),
    row: narrativeStateRowSchema,
    replacementStateId: z.string().min(1).optional()
  })
  .strict();

const listNarrativeStateOutputSchema = z
  .object({
    relationships: z.array(relationshipStateRowSchema),
    consequences: z.array(narrativeConsequenceRowSchema),
    threads: z.array(narrativeThreadRowSchema)
  })
  .strict();

const narrativeInfluenceExplanationSchema = z
  .object({
    explanationRef: z.string().min(1),
    eventId: z.number().int().nullable(),
    turnId: z.string().min(1),
    policyVersionId: z.number().int(),
    stateIds: z.array(z.string().min(1)),
    visibility: visibilitySchema,
    decisionKind: z.literal('narrative_influence'),
    summary: z.string().min(1),
    outcomeEventId: z.number().int().nullable(),
    createdAt: z.string()
  })
  .strict();

const narrativeRefInputSchema = z
  .object({
    kind: narrativeRefKindSchema,
    id: stringOrNumberIdInputSchema
  })
  .strict();

type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

function appendNarrativeEvent(
  ctx: ToolContext,
  kind: string,
  payload: unknown,
  state: { visibility: z.output<typeof visibilitySchema> }
) {
  ctx.eventLog.append(ctx.sessionId, kind, payload, state.visibility, ctx.getEventMetadata());
}

function parseDetailJson(detailJson: string): unknown {
  try {
    const detail: unknown = JSON.parse(detailJson);
    return detail;
  } catch {
    return null;
  }
}

function findNarrativeStateById(ctx: ToolContext, stateId: string): NarrativeStateRow | null {
  const snapshot = ctx.narrativeStateService.listNarrativeState();

  return (
    snapshot.relationships.find((row) => row.id === stateId) ??
    snapshot.consequences.find((row) => row.id === stateId) ??
    snapshot.threads.find((row) => row.id === stateId) ??
    null
  );
}

export const narrativeTools: readonly Tool[] = [
  defineTool({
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
  }),
  defineTool({
    name: 'upsert_relationship_state',
    description: 'Create or update a narrative relationship state.',
    input: z
      .object({
        kind: nonEmptyStringInputSchema,
        source: narrativeRefInputSchema,
        target: narrativeRefInputSchema,
        summary: nonEmptyStringInputSchema,
        visibility: visibilitySchema.optional(),
        promotion: narrativePromotionSchema.optional(),
        strengthValue: z.number().optional(),
        rankKey: nonEmptyStringInputSchema.optional()
      })
      .strict(),
    output: relationshipStateRowSchema,
    handler: (input, ctx) =>
      promiseTry(() => {
        const committed = ctx.transaction(() => {
          const result = ctx.narrativeStateService.upsertRelationshipState(input);

          appendNarrativeEvent(
            ctx,
            'relationship_state_changed',
            {
              stateId: result.id,
              kind: result.kind,
              source: { kind: result.sourceRefKind, id: result.sourceRefId },
              target: { kind: result.targetRefKind, id: result.targetRefId },
              summary: result.summary,
              visibility: result.visibility,
              promotion: result.promotion,
              status: result.status,
              strengthValue: result.strengthValue,
              rankKey: result.rankKey
            },
            result
          );

          return result;
        });

        assertToolOutput('upsert_relationship_state', relationshipStateRowSchema, committed);

        return committed;
      })
  }),
  defineTool({
    name: 'record_narrative_consequence',
    description: 'Record a narrative consequence tied to the current campaign.',
    input: z
      .object({
        kind: nonEmptyStringInputSchema,
        subject: narrativeRefInputSchema.optional(),
        target: narrativeRefInputSchema.optional(),
        scope: narrativeScopeSchema,
        summary: nonEmptyStringInputSchema,
        detail: z.record(z.string(), z.unknown()),
        visibility: visibilitySchema.optional(),
        promotion: narrativePromotionSchema.optional()
      })
      .strict(),
    output: narrativeConsequenceRowSchema,
    handler: (input, ctx) =>
      promiseTry(() => {
        const committed = ctx.transaction(() => {
          const result = ctx.narrativeStateService.recordNarrativeConsequence(input);

          appendNarrativeEvent(
            ctx,
            'narrative_consequence_recorded',
            {
              stateId: result.id,
              kind: result.kind,
              subject: result.subjectRefKind
                ? { kind: result.subjectRefKind, id: result.subjectRefId }
                : undefined,
              target: result.targetRefKind
                ? { kind: result.targetRefKind, id: result.targetRefId }
                : undefined,
              scope: result.scope,
              summary: result.summary,
              detail: parseDetailJson(result.detailJson),
              visibility: result.visibility,
              promotion: result.promotion,
              status: result.status
            },
            result
          );

          return result;
        });

        assertToolOutput('record_narrative_consequence', narrativeConsequenceRowSchema, committed);

        return committed;
      })
  }),
  defineTool({
    name: 'advance_narrative_thread',
    description: 'Advance or create a narrative thread.',
    input: z
      .object({
        threadId: stringOrNumberIdInputSchema.optional(),
        kind: nonEmptyStringInputSchema,
        title: nonEmptyStringInputSchema,
        subject: narrativeRefInputSchema.optional(),
        target: narrativeRefInputSchema.optional(),
        summary: nonEmptyStringInputSchema,
        visibility: visibilitySchema.optional(),
        promotion: narrativePromotionSchema.optional(),
        nextStatus: narrativeThreadNextStatusSchema.optional()
      })
      .strict(),
    output: narrativeThreadRowSchema,
    handler: (input, ctx) =>
      promiseTry(() => {
        const committed = ctx.transaction(() => {
          const result = ctx.narrativeStateService.advanceNarrativeThread(input);

          appendNarrativeEvent(
            ctx,
            'narrative_thread_changed',
            {
              stateId: result.id,
              kind: result.kind,
              title: result.title,
              subject: result.subjectRefKind
                ? { kind: result.subjectRefKind, id: result.subjectRefId }
                : undefined,
              target: result.targetRefKind
                ? { kind: result.targetRefKind, id: result.targetRefId }
                : undefined,
              summary: result.summary,
              visibility: result.visibility,
              promotion: result.promotion,
              status: result.status
            },
            result
          );

          return result;
        });

        assertToolOutput('advance_narrative_thread', narrativeThreadRowSchema, committed);

        return committed;
      })
  }),
  defineTool({
    name: 'promote_narrative_state',
    description: 'Promote a narrative state into a more prominent tier.',
    input: z
      .object({
        stateType: narrativeStateTypeSchema,
        stateId: stringOrNumberIdInputSchema,
        promotion: narrativePromotionSchema
      })
      .strict(),
    output: promoteNarrativeStateOutputSchema,
    handler: (input, ctx) =>
      promiseTry(() => {
        const committed = ctx.transaction(() => {
          const row = ctx.narrativeStateService.promoteNarrativeState(input);

          appendNarrativeEvent(
            ctx,
            'narrative_state_promoted',
            {
              stateType: input.stateType,
              stateId: input.stateId,
              promotion: input.promotion,
              visibility: row.visibility,
              status: row.status
            },
            row
          );

          return { row };
        });

        assertToolOutput('promote_narrative_state', promoteNarrativeStateOutputSchema, committed);

        return committed;
      })
  }),
  defineTool({
    name: 'resolve_narrative_state',
    description: 'Resolve a narrative state into a terminal status.',
    input: z
      .object({
        stateType: narrativeStateTypeSchema,
        stateId: stringOrNumberIdInputSchema,
        terminalStatus: narrativeTerminalStatusSchema,
        reasonCode: nonEmptyStringInputSchema,
        replacementStateId: stringOrNumberIdInputSchema.optional()
      })
      .strict(),
    output: resolveNarrativeStateOutputSchema,
    handler: (input, ctx) =>
      promiseTry(() => {
        const committed = ctx.transaction(() => {
          const result = ctx.narrativeStateService.resolveNarrativeState(input);

          appendNarrativeEvent(
            ctx,
            'narrative_state_resolved',
            {
              stateType: result.stateType,
              stateId: result.stateId,
              fromStatus: result.fromStatus,
              toStatus: result.toStatus,
              reasonCode: result.reasonCode,
              replacementStateId: result.replacementStateId,
              visibility: result.row.visibility
            },
            result.row
          );

          return result;
        });

        assertToolOutput('resolve_narrative_state', resolveNarrativeStateOutputSchema, committed);

        return committed;
      })
  }),
  defineTool({
    name: 'list_narrative_state',
    description: 'List the campaign narrative state snapshot.',
    input: z.object({}).strict(),
    output: listNarrativeStateOutputSchema,
    handler: (_input, ctx) =>
      promiseTry(() => {
        const snapshot = ctx.narrativeStateService.listNarrativeState();

        assertToolOutput('list_narrative_state', listNarrativeStateOutputSchema, snapshot);

        return snapshot;
      })
  }),
  defineTool({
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
          const visibility = aggregateRuntimeEventVisibility(
            states.map((state) => state.visibility)
          );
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
  })
];
