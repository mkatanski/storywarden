import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { policyVersionRowSchema, type PolicyVersionRow } from './rows.js';

/** Policy version reads, prepared once when the repository is created. */
export function preparePolicyVersionQueries(db: GameDb) {
  const selectByCampaign = prepareRowQuery(db, {
    label: 'campaign policy version',
    row: policyVersionRowSchema,
    sql: `SELECT
             campaign_id AS campaignId,
             version,
             status,
             created_at AS createdAt,
             activated_at AS activatedAt
           FROM campaign_policy_versions
           WHERE campaign_id = ?
           ORDER BY version ASC`
  });

  return {
    listPolicyVersionsByCampaign(campaignId: string): PolicyVersionRow[] {
      return selectByCampaign.all(campaignId);
    }
  };
}
