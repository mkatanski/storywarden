import { z } from 'zod';

/** The lifecycle status of a `campaign_policy_versions` row. */
export const policyVersionStatusSchema = z.enum(['draft', 'active', 'superseded']);

export type PolicyVersionStatus = z.infer<typeof policyVersionStatusSchema>;

/** A `campaign_policy_versions` row, as `listByCampaign` returns it. */
export const policyVersionRowSchema = z.object({
  campaignId: z.string(),
  version: z.number().int(),
  status: policyVersionStatusSchema,
  createdAt: z.string(),
  activatedAt: z.string().nullable()
});

export type PolicyVersionRow = z.infer<typeof policyVersionRowSchema>;
