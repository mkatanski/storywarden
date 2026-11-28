import { z } from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import { narrativePromotionSchema } from './relationship-state.types';

/** A `narrative_consequences` row. */
export const narrativeConsequenceRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  subjectRefKind: z.string().nullable(),
  subjectRefId: z.string().nullable(),
  targetRefKind: z.string().nullable(),
  targetRefId: z.string().nullable(),
  scope: z.enum(['scene', 'session', 'campaign']),
  summary: z.string(),
  detailJson: z.string(),
  visibility: visibilitySchema,
  promotion: narrativePromotionSchema,
  status: z.enum(['active', 'resolved', 'superseded', 'retired']),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeConsequenceRow = z.infer<typeof narrativeConsequenceRowSchema>;
