import { z } from 'zod';

export const sessionStatusSchema = z.enum(['open', 'closed']);

export type SessionStatus = z.infer<typeof sessionStatusSchema>;

/** A `sessions` row, as `get` and the lists return it. */
export const sessionRecordSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  title: z.string(),
  recap: z.string(),
  status: sessionStatusSchema,
  closedAt: z.string().nullable()
});

export type SessionRecord = z.infer<typeof sessionRecordSchema>;
