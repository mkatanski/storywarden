import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { campaignRecordSchema, type CampaignRecord } from './rows.js';

/** Campaign reads, prepared once when the repository is created. */
export function prepareCampaignQueries(db: GameDb) {
  const selectById = prepareRowQuery(db, {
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
  const selectAll = prepareRowQuery(db, {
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

  return {
    getCampaign(id: string): CampaignRecord | null {
      return selectById.get(id) ?? null;
    },
    listCampaigns(): CampaignRecord[] {
      return selectAll.all();
    }
  };
}
