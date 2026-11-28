import { z } from 'zod';

/** A `canon_entries` row, as `listByCampaign` returns it. */
export const canonEntrySchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string()
});

export type CanonEntry = z.infer<typeof canonEntrySchema>;
