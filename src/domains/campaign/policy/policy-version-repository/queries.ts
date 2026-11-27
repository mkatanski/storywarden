import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { policyVersionRowSchema, type PolicyVersionRow } from './rows.js';

/** Policy version reads, prepared once. */
export class PolicyVersionQueries {
  private readonly selectByCampaign: RowQuery<PolicyVersionRow>;

  constructor(db: GameDb) {
    this.selectByCampaign = prepareRowQuery(db, {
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
  }

  listByCampaign(campaignId: string): PolicyVersionRow[] {
    return this.selectByCampaign.all(campaignId);
  }
}
