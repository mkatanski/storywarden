import type { GameDb } from '../../database.js';

export function listPolicyVersionsByCampaign(db: GameDb, campaignId: string) {
  return db
    .prepare(
      `SELECT
             campaign_id AS campaignId,
             version,
             status,
             created_at AS createdAt,
             activated_at AS activatedAt
           FROM campaign_policy_versions
           WHERE campaign_id = ?
           ORDER BY version ASC`
    )
    .all(campaignId);
}
