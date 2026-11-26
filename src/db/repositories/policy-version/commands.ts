import type { GameDb } from '../../database.js';
import type { PolicyVersionStatus } from './rows.js';

export type UpsertPolicyVersionInput = {
  campaignId: string;
  version: number;
  status: PolicyVersionStatus;
  activatedAt?: string;
};

export type UpsertInactivePolicyVersionInput = {
  campaignId: string;
  version: number;
  status: Exclude<PolicyVersionStatus, 'active'>;
  activatedAt?: string;
};

export type ActivatePolicyVersionInput = {
  campaignId: string;
  version: number;
  activatedAt: string;
};

// Each command runs inside the transaction that `createPolicyVersionRepository` wraps it in.

/** Supersedes the other active rows, upserts this one and points the campaign at it. */
export function upsertActivePolicyVersion(db: GameDb, input: UpsertPolicyVersionInput) {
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

/** Activates an existing row, supersedes the other active rows and points the campaign at it. */
export function activatePolicyVersion(db: GameDb, input: ActivatePolicyVersionInput) {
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

/** Upserts a draft or superseded row; refuses to demote the campaign's active version. */
export function upsertInactivePolicyVersion(db: GameDb, input: UpsertInactivePolicyVersionInput) {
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
