import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareExistsQuery, prepareRowQuery } from '#infra/db/row-query.js';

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

/** The reads the active-policy commands make, prepared once when the repository is created. */
export function prepareActivePolicyLookups(db: GameDb) {
  return {
    campaign: prepareExistsQuery(
      db,
      `SELECT id
         FROM campaigns
         WHERE id = ?`
    ),
    policyVersion: prepareExistsQuery(
      db,
      `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
    ),
    seedCampaign: prepareRowQuery(db, {
      label: 'campaign policy seed',
      row: seedCampaignRowSchema,
      sql: `SELECT
           id,
           active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
    })
  };
}

export type ActivePolicyLookups = ReturnType<typeof prepareActivePolicyLookups>;

// These keep `campaigns.active_policy_version` and the `campaign_policy_versions` lifecycle rows
// in step. Each runs inside the transaction that `createCampaignRepository` wraps it in.

/** Makes `activePolicyVersion` the only active lifecycle row and points the campaign at it. */
export function syncActivePolicyVersion(
  db: GameDb,
  lookups: ActivePolicyLookups,
  input: SyncActivePolicyVersionInput
) {
  if (!lookups.campaign.exists(input.id)) {
    throw new Error(`Cannot set active policy for missing campaign ${input.id}`);
  }

  if (!lookups.policyVersion.exists(input.id, input.activePolicyVersion)) {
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
  lookups: ActivePolicyLookups,
  campaignId: string,
  syncInTransaction: (input: SyncActivePolicyVersionInput) => void
) {
  const campaign = lookups.seedCampaign.get(campaignId);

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
