import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  campaignPolicyVersions,
  campaigns,
  runInTransaction,
  runStatement,
  selectExists,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';

const seedCampaignRow = {
  label: 'campaign policy seed',
  row: z.object({
    id: z.string(),
    activePolicyVersion: z.number().int()
  })
};

/** The campaign whose active policy version the seed writes. */
type SeededCampaign = z.infer<typeof seedCampaignRow.row>;

/**
 * Seeds the lifecycle row of a new campaign's active policy version and keeps
 * `campaigns.active_policy_version` in step with it. `DrizzleCampaignRepository` runs the seed in
 * the transaction of the campaign insert; the sync opens its own transaction, which nests there as
 * a savepoint. Activating another version later is `PolicyVersionRepository.activate`.
 */
export class ActivePolicyCommands {
  constructor(private readonly db: DrizzleDb) {}

  /**
   * Creates the lifecycle row for the campaign's current active policy version when it is
   * missing, then syncs it. Runs inside the transaction of the campaign insert, so the sync nests
   * as a savepoint.
   */
  seedPolicyVersion(campaignId: string): void {
    const campaign = selectRow(
      this.db
        .select({ id: campaigns.id, activePolicyVersion: campaigns.activePolicyVersion })
        .from(campaigns)
        .where(eq(campaigns.id, campaignId)),
      seedCampaignRow
    );

    if (!campaign) {
      throw new Error(`Cannot seed policy version for missing campaign ${campaignId}`);
    }

    // `OR IGNORE` also skips a row that breaks a NOT NULL or CHECK constraint, which Drizzle's
    // `onConflictDoNothing` does not, so the statement stays raw SQL.
    runStatement({
      run: () =>
        this.db.run(
          sql`INSERT OR IGNORE INTO campaign_policy_versions (
                campaign_id,
                version,
                status,
                activated_at
              ) VALUES (
                ${campaign.id},
                ${campaign.activePolicyVersion},
                'active',
                CURRENT_TIMESTAMP
              )`
        )
    });

    this.syncActivePolicyVersion(campaign);
  }

  /**
   * Makes the campaign's active policy version the only active lifecycle row and points the
   * campaign at it, in its own transaction.
   */
  private syncActivePolicyVersion(input: SeededCampaign): void {
    runInTransaction(this.db, () => {
      this.writeActivePolicyVersion(input);
    });
  }

  private writeActivePolicyVersion(input: SeededCampaign): void {
    const policyVersionExists = selectExists(
      this.db
        .select({ found: sql`1` })
        .from(campaignPolicyVersions)
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, input.id),
            eq(campaignPolicyVersions.version, input.activePolicyVersion)
          )
        )
    );

    if (!policyVersionExists) {
      throw new Error(
        `Cannot set active policy version ${input.activePolicyVersion} for campaign ${input.id}`
      );
    }

    runStatement(
      this.db
        .update(campaignPolicyVersions)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, input.id),
            ne(campaignPolicyVersions.version, input.activePolicyVersion),
            eq(campaignPolicyVersions.status, 'active')
          )
        )
    );

    runStatement(
      this.db
        .update(campaignPolicyVersions)
        .set({
          status: 'active',
          activatedAt: sql`COALESCE(${campaignPolicyVersions.activatedAt}, CURRENT_TIMESTAMP)`
        })
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, input.id),
            eq(campaignPolicyVersions.version, input.activePolicyVersion)
          )
        )
    );

    runStatement(
      this.db
        .update(campaigns)
        .set({ activePolicyVersion: input.activePolicyVersion })
        .where(eq(campaigns.id, input.id))
    );
  }
}
