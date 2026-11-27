import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import type { ResolutionResult } from '#domains/resolution/index.js';
import type { ToolContext } from './context.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema
} from './schemas.js';

const resolutionVisibilitySchema = z.enum(['public', 'hidden']);

const rollEdgeSchema = z.object({
  advantageCount: z.number().int().min(0),
  disadvantageCount: z.number().int().min(0)
});

const participantRequestInputSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.enum(['rolled', 'hidden_roll']),
    seed: z.number().int(),
    edge: rollEdgeSchema.optional()
  }),
  z.object({
    source: z.literal('passive'),
    reasonCode: nonEmptyStringInputSchema
  }),
  z.object({
    source: z.literal('auto'),
    reasonCode: nonEmptyStringInputSchema
  })
]);

const resolutionModifierSchema = z.object({
  label: z.string().min(1),
  value: z.number(),
  source: z.enum(['profile', 'module_sheet', 'derived_cache', 'ad_hoc'])
});

const resolutionRollSchema = z.object({
  notation: z.enum(['1d20', '2d20']),
  seed: z.number().int(),
  rolls: z.array(z.number().int()),
  kept: z.array(z.number().int()),
  dropped: z.array(z.number().int()).optional(),
  modifier: z.number(),
  total: z.number(),
  naturalD20: z.number().int()
});

const difficultyTargetOutputSchema = z.object({
  kind: z.literal('dc'),
  value: z.number(),
  label: z.string().min(1).optional(),
  visibility: resolutionVisibilitySchema
});

const difficultyTargetInputSchema = z.object({
  kind: z.literal('dc'),
  value: z.number(),
  label: nonEmptyStringInputSchema.optional(),
  visibility: resolutionVisibilitySchema
});

const attackTargetSchema = z.object({
  kind: z.enum(['armor_class', 'dc']),
  value: z.number(),
  visibility: resolutionVisibilitySchema
});

const opposedTotalTargetSchema = z.object({
  kind: z.literal('opposed_total'),
  participant: z.literal('opponent'),
  value: z.number(),
  visibility: resolutionVisibilitySchema
});

export const resolutionResultSchema = z.object({
  kind: z.enum(['check', 'save', 'attack', 'contest']),
  profileId: z.string().min(1),
  sourceOfResolution: z.enum(['rolled', 'hidden_roll', 'passive', 'auto']),
  rollVisibility: resolutionVisibilitySchema,
  classification: z.enum(['success', 'success_with_cost', 'failure']),
  appliedRollMode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  reasonCode: z.string().min(1).optional(),
  actorSubject: runtimeSubjectRefOutputSchema,
  opponentSubject: runtimeSubjectRefOutputSchema.optional(),
  rolls: z.array(resolutionRollSchema),
  modifiers: z.array(resolutionModifierSchema),
  opponentModifiers: z.array(resolutionModifierSchema).optional(),
  total: z.number(),
  target: z.union([difficultyTargetOutputSchema, attackTargetSchema, opposedTotalTargetSchema]),
  specialFlags: z.array(z.enum(['nat_1', 'nat_20']))
});

const requestedClassificationSchema = z.literal('success_with_cost').optional();

function resolutionEventVisibility(result: ResolutionResult) {
  return result.rollVisibility === 'hidden' || result.target.visibility === 'hidden'
    ? 'gm_hidden'
    : 'public';
}

function logResolution<T extends ResolutionResult>(ctx: ToolContext, result: T): T {
  ctx.eventLog.append(
    ctx.sessionId,
    'resolution_resolved',
    result,
    resolutionEventVisibility(result)
  );

  return result;
}

export const resolutionTools: readonly DefinedTool[] = [
  defineTool({
    name: 'resolve_check',
    description: 'Resolve a module-defined check deterministically.',
    input: z.object({
      profileId: nonEmptyStringInputSchema,
      actorSubject: runtimeSubjectRefInputSchema,
      actor: participantRequestInputSchema,
      target: difficultyTargetInputSchema,
      requestedClassification: requestedClassificationSchema
    }),
    output: resolutionResultSchema,
    handler: (input, ctx) =>
      promiseTry(() => logResolution(ctx, ctx.resolutionService.resolveCheck(input)))
  }),
  defineTool({
    name: 'resolve_save',
    description: 'Resolve a module-defined save deterministically.',
    input: z.object({
      profileId: nonEmptyStringInputSchema,
      actorSubject: runtimeSubjectRefInputSchema,
      actor: participantRequestInputSchema,
      target: difficultyTargetInputSchema,
      requestedClassification: requestedClassificationSchema
    }),
    output: resolutionResultSchema,
    handler: (input, ctx) =>
      promiseTry(() => logResolution(ctx, ctx.resolutionService.resolveSave(input)))
  }),
  defineTool({
    name: 'resolve_attack',
    description: 'Resolve a module-defined attack deterministically.',
    input: z.object({
      profileId: nonEmptyStringInputSchema,
      actorSubject: runtimeSubjectRefInputSchema,
      opponentSubject: runtimeSubjectRefInputSchema.optional(),
      actor: participantRequestInputSchema,
      targetOverride: attackTargetSchema.optional(),
      targetVisibility: resolutionVisibilitySchema.optional(),
      requestedClassification: requestedClassificationSchema
    }),
    output: resolutionResultSchema,
    handler: (input, ctx) =>
      promiseTry(() => logResolution(ctx, ctx.resolutionService.resolveAttack(input)))
  }),
  defineTool({
    name: 'resolve_contest',
    description: 'Resolve a module-defined contest deterministically.',
    input: z.object({
      profileId: nonEmptyStringInputSchema,
      actorSubject: runtimeSubjectRefInputSchema,
      opponentSubject: runtimeSubjectRefInputSchema,
      actor: participantRequestInputSchema,
      opponent: participantRequestInputSchema,
      requestedClassification: requestedClassificationSchema
    }),
    output: resolutionResultSchema,
    handler: (input, ctx) =>
      promiseTry(() => logResolution(ctx, ctx.resolutionService.resolveContest(input)))
  })
];
