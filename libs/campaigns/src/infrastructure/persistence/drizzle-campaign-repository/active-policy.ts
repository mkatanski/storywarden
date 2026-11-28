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

export type SyncActivePolicyVersionInput = {
  id: string;
  activePolicyVersion: number;
  locale?: string;
};

const seedCampaignRow = {
  label: 'campaign policy seed',
  row: z.object({
    id: z.string(),
    activePolicyVersion: z.number().int()
  })
};

/**
 * Keeps `campaigns.active_policy_version` and the `campaign_policy_versions` lifecycle rows in
 * step. The sync opens its own transaction, so it nests as a savepoint under the seed, which
 * `DrizzleCampaignRepository` runs in the transaction of the campaign insert, and under
 * `setActivePolicy`, which it wraps in a transaction.
 */
export class ActivePolicyCommands {
  constructor(private readonly db: DrizzleDb) {}

  /**
   * Makes `activePolicyVersion` the only active lifecycle row and points the campaign at it, in
   * its own transaction.
   */
  syncActivePolicyVersion(input: SyncActivePolicyVersionInput): void {
    runInTransaction(this.db, () => {
      this.writeActivePolicyVersion(input);
    });
  }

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

    this.syncActivePolicyVersion({
      id: campaign.id,
      activePolicyVersion: campaign.activePolicyVersion
    });
  }

  private writeActivePolicyVersion(input: SyncActivePolicyVersionInput): void {
    const campaignExists = selectExists(
      this.db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.id, input.id))
    );

    if (!campaignExists) {
      throw new Error(`Cannot set active policy for missing campaign ${input.id}`);
    }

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
        .set(
          input.locale === undefined
            ? { activePolicyVersion: input.activePolicyVersion }
            : { activePolicyVersion: input.activePolicyVersion, locale: input.locale }
        )
        .where(eq(campaigns.id, input.id))
    );
  }
}
