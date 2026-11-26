import { randomUUID } from 'node:crypto';
import type { PlayMode } from '../../../core/types.js';
import type { GameDb } from '../../database.js';

export type CampaignInput = {
  id?: string;
  name: string;
  playMode: PlayMode;
  systemModuleId?: string;
  systemModuleVersion?: string;
  locale?: string;
  activePolicyVersion?: number;
};

const DEFAULT_SYSTEM_MODULE_ID = 'example-fantasy';
const DEFAULT_SYSTEM_MODULE_VERSION = '0.2.0';
const DEFAULT_LOCALE = 'en';
const DEFAULT_ACTIVE_POLICY_VERSION = 1;

// `seedPolicyVersionForCampaign` is the repository's transactional seed. The campaign insert
// itself runs outside it, as before.

/** Inserts the campaign unless its id already exists, then seeds its active policy version. */
export function ensureCampaign(
  db: GameDb,
  input: CampaignInput,
  seedPolicyVersionForCampaign: (campaignId: string) => void
) {
  const id = input.id ?? randomUUID();

  db.prepare(
    `INSERT INTO campaigns (
           id,
           name,
           play_mode,
           system_module_id,
           system_module_version,
           locale,
           active_policy_version
         )
         VALUES (@id, @name, @playMode, @systemModuleId, @systemModuleVersion, @locale, @activePolicyVersion)
         ON CONFLICT(id) DO NOTHING`
  ).run({
    id,
    name: input.name,
    playMode: input.playMode,
    systemModuleId: input.systemModuleId ?? DEFAULT_SYSTEM_MODULE_ID,
    systemModuleVersion: input.systemModuleVersion ?? DEFAULT_SYSTEM_MODULE_VERSION,
    locale: input.locale ?? DEFAULT_LOCALE,
    activePolicyVersion: input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
  });

  seedPolicyVersionForCampaign(id);

  return id;
}

/** Inserts a campaign under a new id, then seeds its active policy version. */
export function createCampaign(
  db: GameDb,
  input: CampaignInput,
  seedPolicyVersionForCampaign: (campaignId: string) => void
) {
  const id = randomUUID();

  db.prepare(
    `INSERT INTO campaigns (
           id,
           name,
           play_mode,
           system_module_id,
           system_module_version,
           locale,
           active_policy_version
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.name,
    input.playMode,
    input.systemModuleId ?? DEFAULT_SYSTEM_MODULE_ID,
    input.systemModuleVersion ?? DEFAULT_SYSTEM_MODULE_VERSION,
    input.locale ?? DEFAULT_LOCALE,
    input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
  );

  seedPolicyVersionForCampaign(id);

  return id;
}
