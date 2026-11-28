import { z } from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';

/** Whether a narrative state reaches the GM context or is a candidate for mechanics. */
export const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);

export type NarrativePromotion = z.infer<typeof narrativePromotionSchema>;

/** A `relationship_states` row. */
export const relationshipStateRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  sourceRefKind: z.string(),
  sourceRefId: z.string(),
  targetRefKind: z.string(),
  targetRefId: z.string(),
  summary: z.string(),
  visibility: visibilitySchema,
  promotion: narrativePromotionSchema,
  status: z.enum(['active', 'retired', 'superseded']),
  strengthValue: z.number().int().nullable(),
  rankKey: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type RelationshipStateRow = z.infer<typeof relationshipStateRowSchema>;
