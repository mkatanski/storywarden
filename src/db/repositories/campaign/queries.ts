import type { GameDb } from '../../database.js';
import type { CampaignRecord } from './rows.js';

export function getCampaign(db: GameDb, id: string): CampaignRecord | null {
  return (
    (db
      .prepare(
        `SELECT
             id,
             name,
             play_mode AS playMode,
             system_module_id AS systemModuleId,
             system_module_version AS systemModuleVersion,
             locale,
             active_policy_version AS activePolicyVersion
           FROM campaigns WHERE id = ?`
      )
      .get(id) as CampaignRecord | null) ?? null
  );
}

export function listCampaigns(db: GameDb): CampaignRecord[] {
  return db
    .prepare(
      `SELECT
             id,
             name,
             play_mode AS playMode,
             system_module_id AS systemModuleId,
             system_module_version AS systemModuleVersion,
             locale,
             active_policy_version AS activePolicyVersion
           FROM campaigns
           ORDER BY created_at DESC, id DESC`
    )
    .all() as CampaignRecord[];
}
