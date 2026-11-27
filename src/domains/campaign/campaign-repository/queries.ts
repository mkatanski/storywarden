import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { campaignRecordSchema, type CampaignRecord } from './rows.js';

/** Campaign reads, prepared once. */
export class CampaignQueries {
  private readonly selectById: RowQuery<CampaignRecord>;
  private readonly selectAll: RowQuery<CampaignRecord>;

  constructor(db: GameDb) {
    this.selectById = prepareRowQuery(db, {
      label: 'campaign',
      row: campaignRecordSchema,
      sql: `SELECT
             id,
             name,
             play_mode AS playMode,
             system_module_id AS systemModuleId,
             system_module_version AS systemModuleVersion,
             locale,
             active_policy_version AS activePolicyVersion
           FROM campaigns WHERE id = ?`
    });
    this.selectAll = prepareRowQuery(db, {
      label: 'campaign',
      row: campaignRecordSchema,
      sql: `SELECT
             id,
             name,
             play_mode AS playMode,
             system_module_id AS systemModuleId,
             system_module_version AS systemModuleVersion,
             locale,
             active_policy_version AS activePolicyVersion
           FROM campaigns
           ORDER BY created_at DESC, id DESC`
    });
  }

  get(id: string): CampaignRecord | null {
    return this.selectById.get(id) ?? null;
  }

  list(): CampaignRecord[] {
    return this.selectAll.all();
  }
}
