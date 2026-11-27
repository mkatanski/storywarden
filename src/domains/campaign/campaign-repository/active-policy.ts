import { z } from 'zod';
import { runInTransaction, type GameDb } from '#infra/db/database.js';
import {
  prepareExistsQuery,
  prepareRowQuery,
  type ExistsQuery,
  type RowQuery
} from '#infra/db/row-query.js';

export type SyncActivePolicyVersionInput = {
  id: string;
  activePolicyVersion: number;
  locale?: string;
};

export type SetActivePolicyInput = { id: string; activePolicyVersion: number; locale: string };

const seedCampaignRowSchema = z.object({
  id: z.string(),
  activePolicyVersion: z.number().int()
});

type SeedCampaignRow = z.infer<typeof seedCampaignRowSchema>;

/**
 * Keeps `campaigns.active_policy_version` and the `campaign_policy_versions` lifecycle rows in
 * step. The sync opens its own transaction, so it nests as a savepoint under the seed, which
 * `SqliteCampaignRepository` runs in the transaction of the campaign insert, and under
 * `setActivePolicy`, which it wraps in a transaction.
 */
export class ActivePolicyCommands {
  private readonly campaign: ExistsQuery;
  private readonly policyVersion: ExistsQuery;
  private readonly seedCampaign: RowQuery<SeedCampaignRow>;

  constructor(private readonly db: GameDb) {
    this.campaign = prepareExistsQuery(
      db,
      `SELECT id
         FROM campaigns
         WHERE id = ?`
    );
    this.policyVersion = prepareExistsQuery(
      db,
      `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
    );
    this.seedCampaign = prepareRowQuery(db, {
      label: 'campaign policy seed',
      row: seedCampaignRowSchema,
      sql: `SELECT
           id,
           active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
    });
  }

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
    const campaign = this.seedCampaign.get(campaignId);

    if (!campaign) {
      throw new Error(`Cannot seed policy version for missing campaign ${campaignId}`);
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, 'active', CURRENT_TIMESTAMP)`
      )
      .run(campaign.id, campaign.activePolicyVersion);

    this.syncActivePolicyVersion({
      id: campaign.id,
      activePolicyVersion: campaign.activePolicyVersion
    });
  }

  private writeActivePolicyVersion(input: SyncActivePolicyVersionInput): void {
    if (!this.campaign.exists(input.id)) {
      throw new Error(`Cannot set active policy for missing campaign ${input.id}`);
    }

    if (!this.policyVersion.exists(input.id, input.activePolicyVersion)) {
      throw new Error(
        `Cannot set active policy version ${input.activePolicyVersion} for campaign ${input.id}`
      );
    }

    this.db
      .prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      )
      .run(input.id, input.activePolicyVersion);

    this.db
      .prepare(
        `UPDATE campaign_policy_versions
       SET status = 'active',
           activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP)
       WHERE campaign_id = ?
         AND version = ?`
      )
      .run(input.id, input.activePolicyVersion);

    if (input.locale === undefined) {
      this.db
        .prepare(
          `UPDATE campaigns
         SET active_policy_version = ?
         WHERE id = ?`
        )
        .run(input.activePolicyVersion, input.id);
      return;
    }

    this.db
      .prepare(
        `UPDATE campaigns
       SET active_policy_version = ?,
           locale = ?
       WHERE id = ?`
      )
      .run(input.activePolicyVersion, input.locale, input.id);
  }
}
