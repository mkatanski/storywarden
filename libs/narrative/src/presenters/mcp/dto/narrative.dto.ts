import * as z from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import { narrativeRefKindSchema } from '../../../domain/narrative.types';
import { stringOrNumberIdInputSchema } from '@storywarden/core/mcp';

export const narrativeRegisterRefKindSchema = z.enum(['npc', 'location']);
export const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);
export const narrativeScopeSchema = z.enum(['scene', 'session', 'campaign']);
export const narrativeStateTypeSchema = z.enum(['relationship', 'consequence', 'thread']);
export const narrativeThreadNextStatusSchema = z.enum(['open', 'advanced']);
export const narrativeTerminalStatusSchema = z.enum([
  'retired',
  'superseded',
  'resolved',
  'closed'
]);

export const narrativeRefRowSchema = z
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

export const relationshipStateRowSchema = z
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

export const narrativeConsequenceRowSchema = z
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

export const narrativeThreadRowSchema = z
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

/** `{ row }`, the same shape `resolve_narrative_state` uses for its row. */
export const promoteNarrativeStateOutputSchema = z
  .object({ row: narrativeStateRowSchema })
  .strict();

export const resolveNarrativeStateOutputSchema = z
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

export const listNarrativeStateOutputSchema = z
  .object({
    relationships: z.array(relationshipStateRowSchema),
    consequences: z.array(narrativeConsequenceRowSchema),
    threads: z.array(narrativeThreadRowSchema)
  })
  .strict();

export const narrativeInfluenceExplanationSchema = z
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

export const narrativeRefInputSchema = z
  .object({
    kind: narrativeRefKindSchema,
    id: stringOrNumberIdInputSchema
  })
  .strict();
