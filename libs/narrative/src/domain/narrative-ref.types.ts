import { z } from 'zod';

/** A `campaign_narrative_refs` row: an NPC or location a campaign registered. */
export const narrativeRefRowSchema = z.object({
  campaignId: z.string(),
  refKind: z.enum(['npc', 'location']),
  refId: z.string(),
  displayName: z.string(),
  status: z.enum(['active', 'retired']),
  metadataJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeRefRow = z.infer<typeof narrativeRefRowSchema>;
