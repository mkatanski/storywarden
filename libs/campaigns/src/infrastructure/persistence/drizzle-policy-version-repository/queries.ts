import { eq } from 'drizzle-orm';
import { campaignPolicyVersions, selectRows, type DrizzleDb } from '@storywarden/core/database';
import {
  policyVersionRowSchema,
  type PolicyVersionRow
} from '../../../domain/policy/policy-version.types';

const policyVersionRow = { label: 'campaign policy version', row: policyVersionRowSchema };

/** Policy version reads. */
export class PolicyVersionQueries {
  constructor(private readonly db: DrizzleDb) {}

  listByCampaign(campaignId: string): PolicyVersionRow[] {
    return selectRows(
      this.db
        .select({
          campaignId: campaignPolicyVersions.campaignId,
          version: campaignPolicyVersions.version,
          status: campaignPolicyVersions.status,
          createdAt: campaignPolicyVersions.createdAt,
          activatedAt: campaignPolicyVersions.activatedAt
        })
        .from(campaignPolicyVersions)
        .where(eq(campaignPolicyVersions.campaignId, campaignId))
        .orderBy(campaignPolicyVersions.version),
      policyVersionRow
    );
  }
}
