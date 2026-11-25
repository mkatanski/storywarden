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
  const syncActivePolicyVersion = db.transaction(
    (input: { id: string; activePolicyVersion: number; locale?: string }) => {
      const campaign = db
        .prepare(
          `SELECT id
         FROM campaigns
         WHERE id = ?`
        )
        .get(input.id) as { id: string } | undefined;

      if (!campaign) {
        throw new Error(`Cannot set active policy for missing campaign ${input.id}`);
      }

      const policyVersion = db
        .prepare(
          `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
        )
        .get(input.id, input.activePolicyVersion) as { 1: number } | undefined;

      if (!policyVersion) {
        throw new Error(
          `Cannot set active policy version ${input.activePolicyVersion} for campaign ${input.id}`
        );
      }

      db.prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      ).run(input.id, input.activePolicyVersion);

      db.prepare(
        `UPDATE campaign_policy_versions
       SET status = 'active',
           activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP)
       WHERE campaign_id = ?
         AND version = ?`
      ).run(input.id, input.activePolicyVersion);

      if (input.locale === undefined) {
        db.prepare(
          `UPDATE campaigns
         SET active_policy_version = ?
         WHERE id = ?`
        ).run(input.activePolicyVersion, input.id);
        return;
      }

      db.prepare(
        `UPDATE campaigns
       SET active_policy_version = ?,
           locale = ?
       WHERE id = ?`
      ).run(input.activePolicyVersion, input.locale, input.id);
    }
  );

  const seedPolicyVersionForCampaign = db.transaction((campaignId: string) => {
    const campaign = db
      .prepare(
        `SELECT
           id,
           active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
      )
      .get(campaignId) as
      | {
          id: string;
          activePolicyVersion: number;
        }
      | undefined;

    if (!campaign) {
      throw new Error(`Cannot seed policy version for missing campaign ${campaignId}`);
    }

    db.prepare(
      `INSERT OR IGNORE INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, 'active', CURRENT_TIMESTAMP)`
    ).run(campaign.id, campaign.activePolicyVersion);

    syncActivePolicyVersion({
      id: campaign.id,
      activePolicyVersion: campaign.activePolicyVersion
    });
  });

  const setActivePolicy = db.transaction(
    (input: { id: string; activePolicyVersion: number; locale: string }) => {
      syncActivePolicyVersion(input);
    }
  );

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
        systemModuleVersion: input.systemModuleVersion ?? DEFAULT_SYSTEM_MODULE_VERSION,
        locale: input.locale ?? DEFAULT_LOCALE,
        activePolicyVersion: input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
      });

      seedPolicyVersionForCampaign(id);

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

      seedPolicyVersionForCampaign(id);

      return id;
    },
    get(id: string): CampaignRecord | null {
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
    },
    list(): CampaignRecord[] {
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
    },
    setActivePolicy(input: { id: string; activePolicyVersion: number; locale: string }) {
      setActivePolicy(input);
    }
  };
}
