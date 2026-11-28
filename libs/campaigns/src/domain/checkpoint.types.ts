import { z } from 'zod';

/** A saved checkpoint's id and label, as `listRecent` returns them. */
export const checkpointSummarySchema = z.object({ id: z.string(), label: z.string() });

export type CheckpointSummary = z.infer<typeof checkpointSummarySchema>;
