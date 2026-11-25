import type { GameDb } from '../database.js';

export type PolicyVersionStatus = 'draft' | 'active' | 'superseded';

export function createPolicyVersionRepository(db: GameDb) {
  const upsertActive = db.transaction(
    (input: {
      campaignId: string;
      version: number;
      status: PolicyVersionStatus;
      activatedAt?: string;
    }) => {
      db.prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      ).run(input.campaignId, input.version);

      db.prepare(
        `INSERT INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT(campaign_id, version) DO UPDATE SET
         status = excluded.status,
         activated_at = COALESCE(excluded.activated_at, campaign_policy_versions.activated_at)`
      ).run(input.campaignId, input.version, input.status, input.activatedAt ?? null);

      const campaignResult = db
        .prepare(
          `UPDATE campaigns
       SET active_policy_version = ?
       WHERE id = ?`
        )
        .run(input.version, input.campaignId) as { changes: number };

      if (campaignResult.changes !== 1) {
        throw new Error(
          `Cannot activate policy version ${input.version} for missing campaign ${input.campaignId}`
        );
      }
    }
  );

  const activateVersion = db.transaction(
    (input: { campaignId: string; version: number; activatedAt: string }) => {
      const existing = db
        .prepare(
          `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
        )
        .get(input.campaignId, input.version) as { 1: number } | undefined;

      if (!existing) {
        throw new Error(
          `Cannot activate missing policy version ${input.version} for campaign ${input.campaignId}`
        );
      }

      db.prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      ).run(input.campaignId, input.version);

      const result = db
        .prepare(
          `UPDATE campaign_policy_versions
       SET status = 'active',
           activated_at = ?
       WHERE campaign_id = ?
         AND version = ?`
        )
        .run(input.activatedAt, input.campaignId, input.version) as { changes: number };

      if (result.changes !== 1) {
        throw new Error(
          `Failed to activate policy version ${input.version} for campaign ${input.campaignId}`
        );
      }

      const campaignResult = db
        .prepare(
          `UPDATE campaigns
       SET active_policy_version = ?
       WHERE id = ?`
        )
        .run(input.version, input.campaignId) as { changes: number };

      if (campaignResult.changes !== 1) {
        throw new Error(
          `Cannot activate policy version ${input.version} for missing campaign ${input.campaignId}`
        );
      }
    }
  );

  const upsertInactive = db.transaction(
    (input: {
      campaignId: string;
      version: number;
      status: Exclude<PolicyVersionStatus, 'active'>;
      activatedAt?: string;
    }) => {
      const campaign = db
        .prepare(
          `SELECT active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
        )
        .get(input.campaignId) as { activePolicyVersion: number } | undefined;

      if (!campaign) {
        throw new Error(`Cannot upsert policy version for missing campaign ${input.campaignId}`);
      }

      if (campaign.activePolicyVersion === input.version) {
        throw new Error(
          `Cannot mark active policy version ${input.version} as ${input.status} for campaign ${input.campaignId}`
        );
      }

      db.prepare(
        `INSERT INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT(campaign_id, version) DO UPDATE SET
         status = excluded.status,
         activated_at = COALESCE(campaign_policy_versions.activated_at, excluded.activated_at)`
      ).run(input.campaignId, input.version, input.status, input.activatedAt ?? null);
    }
  );

  return {
    upsert(input: {
      campaignId: string;
      version: number;
      status: PolicyVersionStatus;
      activatedAt?: string;
    }) {
      if (input.status === 'active') {
        upsertActive(input);
        return;
      }

      const { status, ...rest } = input;
      upsertInactive({
        ...rest,
        status
      });
    },
    activate(input: { campaignId: string; version: number; activatedAt: string }) {
      activateVersion(input);
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
             campaign_id AS campaignId,
             version,
             status,
             created_at AS createdAt,
             activated_at AS activatedAt
           FROM campaign_policy_versions
           WHERE campaign_id = ?
           ORDER BY version ASC`
        )
        .all(campaignId);
    }
  };
}
