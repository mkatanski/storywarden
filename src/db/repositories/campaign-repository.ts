import { randomUUID } from 'node:crypto';
import type { PlayMode } from '../../core/types.js';
import type { GameDb } from '../database.js';

type CampaignRecord = {
  id: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
};

type CampaignInput = {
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

export function createCampaignRepository(db: GameDb) {
  return {
    ensure(input: CampaignInput) {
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
        systemModuleVersion:
          input.systemModuleVersion ?? DEFAULT_SYSTEM_MODULE_VERSION,
        locale: input.locale ?? DEFAULT_LOCALE,
        activePolicyVersion:
          input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
      });

      return id;
    },
    create(input: CampaignInput) {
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

      return id;
    },
    get(id: string): CampaignRecord | null {
      return (
        db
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
        .get(id) as CampaignRecord | null
      ) ?? null;
    }
  };
}
