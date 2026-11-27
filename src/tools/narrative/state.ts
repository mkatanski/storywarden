import * as z from 'zod';
import { visibilitySchema } from '#shared/visibility.js';
import { promiseTry } from '#shared/promise-try.js';
import type { ToolContext } from '../context.js';
import { defineTool } from '../define-tool.js';
import { assertToolOutput } from '../tool-contract.js';
import { nonEmptyStringInputSchema, stringOrNumberIdInputSchema } from '../schemas.js';
import {
  listNarrativeStateOutputSchema,
  narrativeConsequenceRowSchema,
  narrativePromotionSchema,
  narrativeRefInputSchema,
  narrativeScopeSchema,
  narrativeStateTypeSchema,
  narrativeTerminalStatusSchema,
  narrativeThreadNextStatusSchema,
  narrativeThreadRowSchema,
  promoteNarrativeStateOutputSchema,
  relationshipStateRowSchema,
  resolveNarrativeStateOutputSchema
} from './schemas.js';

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

export const upsertRelationshipStateTool = defineTool({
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
});

export const recordNarrativeConsequenceTool = defineTool({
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
});

export const advanceNarrativeThreadTool = defineTool({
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
});

export const promoteNarrativeStateTool = defineTool({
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
});

export const resolveNarrativeStateTool = defineTool({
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
});

export const listNarrativeStateTool = defineTool({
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
});
