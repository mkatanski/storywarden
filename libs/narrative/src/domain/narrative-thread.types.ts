import { z } from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import { narrativePromotionSchema } from './relationship-state.types';

/** A `narrative_threads` row. */
export const narrativeThreadRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  title: z.string(),
  subjectRefKind: z.string().nullable(),
  subjectRefId: z.string().nullable(),
  targetRefKind: z.string().nullable(),
  targetRefId: z.string().nullable(),
  summary: z.string(),
  visibility: visibilitySchema,
  promotion: narrativePromotionSchema,
  status: z.enum(['open', 'advanced', 'resolved', 'closed', 'superseded']),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeThreadRow = z.infer<typeof narrativeThreadRowSchema>;
