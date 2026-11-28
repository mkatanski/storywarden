import { z } from 'zod';
import { playModeSchema } from '../../../domain/play-mode.types';

/** A `campaigns` row, as `get` and `list` return it. */
export const campaignRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  playMode: playModeSchema,
  systemModuleId: z.string(),
  systemModuleVersion: z.string(),
  locale: z.string(),
  activePolicyVersion: z.number().int()
});

export type CampaignRecord = z.infer<typeof campaignRecordSchema>;
