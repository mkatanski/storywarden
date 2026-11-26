import type { GameDb } from '../../database.js';

export type SyncActivePolicyVersionInput = {
  id: string;
  activePolicyVersion: number;
  locale?: string;
};

export type SetActivePolicyInput = { id: string; activePolicyVersion: number; locale: string };

// These keep `campaigns.active_policy_version` and the `campaign_policy_versions` lifecycle rows
// in step. Each runs inside the transaction that `createCampaignRepository` wraps it in.

/** Makes `activePolicyVersion` the only active lifecycle row and points the campaign at it. */
export function syncActivePolicyVersion(db: GameDb, input: SyncActivePolicyVersionInput) {
  const campaign = db
    .prepare(
      `SELECT id
         FROM campaigns
         WHERE id = ?`
    )
    .get(input.id) as { id: string } | undefined;

  if (!campaign) {
    throw new Error(`Cannot set active policy for missing campaign ${input.id}`);
  }

  const policyVersion = db
    .prepare(
      `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
    )
    .get(input.id, input.activePolicyVersion) as { 1: number } | undefined;

  if (!policyVersion) {
    throw new Error(
      `Cannot set active policy version ${input.activePolicyVersion} for campaign ${input.id}`
    );
  }

  db.prepare(
    `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
  ).run(input.id, input.activePolicyVersion);

  db.prepare(
    `UPDATE campaign_policy_versions
       SET status = 'active',
           activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP)
       WHERE campaign_id = ?
         AND version = ?`
  ).run(input.id, input.activePolicyVersion);

  if (input.locale === undefined) {
    db.prepare(
      `UPDATE campaigns
         SET active_policy_version = ?
         WHERE id = ?`
    ).run(input.activePolicyVersion, input.id);
    return;
  }

  db.prepare(
    `UPDATE campaigns
       SET active_policy_version = ?,
           locale = ?
       WHERE id = ?`
  ).run(input.activePolicyVersion, input.locale, input.id);
}

/**
 * Creates the lifecycle row for the campaign's current active policy version when it is missing,
 * then syncs it. `syncInTransaction` is the transactional sync, so it nests as a savepoint.
 */
export function seedPolicyVersionForCampaign(
  db: GameDb,
  campaignId: string,
  syncInTransaction: (input: SyncActivePolicyVersionInput) => void
) {
  const campaign = db
    .prepare(
      `SELECT
           id,
           active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
    )
    .get(campaignId) as
    | {
        id: string;
        activePolicyVersion: number;
      }
    | undefined;

  if (!campaign) {
    throw new Error(`Cannot seed policy version for missing campaign ${campaignId}`);
  }

  db.prepare(
    `INSERT OR IGNORE INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, 'active', CURRENT_TIMESTAMP)`
  ).run(campaign.id, campaign.activePolicyVersion);

  syncInTransaction({
    id: campaign.id,
    activePolicyVersion: campaign.activePolicyVersion
  });
}
