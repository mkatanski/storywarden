import { type GameDb, prepareRowQuery, type RowQuery } from '@storywarden/core/database';
import {
  policyVersionRowSchema,
  type PolicyVersionRow
} from '../../../domain/policy/policy-version.types';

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
