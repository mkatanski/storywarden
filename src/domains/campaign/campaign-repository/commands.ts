import { randomUUID } from 'node:crypto';
import type { PlayMode } from '../types.js';
import type { GameDb } from '#infra/db/database.js';

export type CampaignInput = {
  id?: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale?: string;
  activePolicyVersion?: number;
};

const DEFAULT_LOCALE = 'en';
const DEFAULT_ACTIVE_POLICY_VERSION = 1;

/**
 * The campaign inserts. Each runs outside any transaction; `SqliteCampaignRepository` seeds the
 * campaign's active policy version in its own transaction afterwards.
 */
export class CampaignCommands {
  constructor(private readonly db: GameDb) {}

  /** Inserts the campaign unless its id already exists, and returns the id. */
  ensureCampaign(input: CampaignInput): string {
    const id = input.id ?? randomUUID();

    this.db
      .prepare(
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
      )
      .run({
        id,
        name: input.name,
        playMode: input.playMode,
        systemModuleId: input.systemModuleId,
        systemModuleVersion: input.systemModuleVersion,
        locale: input.locale ?? DEFAULT_LOCALE,
        activePolicyVersion: input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
      });

    return id;
  }

  /** Inserts a campaign under a new id, and returns the id. */
  createCampaign(input: CampaignInput): string {
    const id = randomUUID();

    this.db
      .prepare(
        `INSERT INTO campaigns (
           id,
           name,
           play_mode,
           system_module_id,
           system_module_version,
           locale,
           active_policy_version
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name,
        input.playMode,
        input.systemModuleId,
        input.systemModuleVersion,
        input.locale ?? DEFAULT_LOCALE,
        input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
      );

    return id;
  }
}
