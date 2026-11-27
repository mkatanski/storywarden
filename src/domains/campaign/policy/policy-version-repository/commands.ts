import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import {
  prepareExistsQuery,
  prepareRowQuery,
  type ExistsQuery,
  type RowQuery
} from '#infra/db/row-query.js';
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

const activePolicyVersionRowSchema = z.object({ activePolicyVersion: z.number().int() });

type ActivePolicyVersionRow = z.infer<typeof activePolicyVersionRowSchema>;

/**
 * The policy version writes. Each method runs inside the transaction that
 * `SqlitePolicyVersionRepository` opens.
 */
export class PolicyVersionCommands {
  private readonly policyVersion: ExistsQuery;
  private readonly campaignActiveVersion: RowQuery<ActivePolicyVersionRow>;

  constructor(private readonly db: GameDb) {
    this.policyVersion = prepareExistsQuery(
      db,
      `SELECT 1
         FROM campaign_policy_versions
         WHERE campaign_id = ?
           AND version = ?`
    );
    this.campaignActiveVersion = prepareRowQuery(db, {
      label: 'campaign active policy version',
      row: activePolicyVersionRowSchema,
      sql: `SELECT active_policy_version AS activePolicyVersion
         FROM campaigns
         WHERE id = ?`
    });
  }

  /** Supersedes the other active rows, upserts this one and points the campaign at it. */
  upsertActive(input: UpsertPolicyVersionInput): void {
    this.db
      .prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      )
      .run(input.campaignId, input.version);

    this.db
      .prepare(
        `INSERT INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT(campaign_id, version) DO UPDATE SET
         status = excluded.status,
         activated_at = COALESCE(excluded.activated_at, campaign_policy_versions.activated_at)`
      )
      .run(input.campaignId, input.version, input.status, input.activatedAt ?? null);

    const campaignResult = this.db
      .prepare(
        `UPDATE campaigns
       SET active_policy_version = ?
       WHERE id = ?`
      )
      .run(input.version, input.campaignId);

    if (campaignResult.changes !== 1) {
      throw new Error(
        `Cannot activate policy version ${input.version} for missing campaign ${input.campaignId}`
      );
    }
  }

  /** Activates an existing row, supersedes the other active rows and points the campaign at it. */
  activate(input: ActivatePolicyVersionInput): void {
    if (!this.policyVersion.exists(input.campaignId, input.version)) {
      throw new Error(
        `Cannot activate missing policy version ${input.version} for campaign ${input.campaignId}`
      );
    }

    this.db
      .prepare(
        `UPDATE campaign_policy_versions
       SET status = 'superseded'
       WHERE campaign_id = ?
         AND version != ?
         AND status = 'active'`
      )
      .run(input.campaignId, input.version);

    const result = this.db
      .prepare(
        `UPDATE campaign_policy_versions
       SET status = 'active',
           activated_at = ?
       WHERE campaign_id = ?
         AND version = ?`
      )
      .run(input.activatedAt, input.campaignId, input.version);

    if (result.changes !== 1) {
      throw new Error(
        `Failed to activate policy version ${input.version} for campaign ${input.campaignId}`
      );
    }

    const campaignResult = this.db
      .prepare(
        `UPDATE campaigns
       SET active_policy_version = ?
       WHERE id = ?`
      )
      .run(input.version, input.campaignId);

    if (campaignResult.changes !== 1) {
      throw new Error(
        `Cannot activate policy version ${input.version} for missing campaign ${input.campaignId}`
      );
    }
  }

  /** Upserts a draft or superseded row; refuses to demote the campaign's active version. */
  upsertInactive(input: UpsertInactivePolicyVersionInput): void {
    const campaign = this.campaignActiveVersion.get(input.campaignId);

    if (!campaign) {
      throw new Error(`Cannot upsert policy version for missing campaign ${input.campaignId}`);
    }

    if (campaign.activePolicyVersion === input.version) {
      throw new Error(
        `Cannot mark active policy version ${input.version} as ${input.status} for campaign ${input.campaignId}`
      );
    }

    this.db
      .prepare(
        `INSERT INTO campaign_policy_versions (
         campaign_id,
         version,
         status,
         activated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT(campaign_id, version) DO UPDATE SET
         status = excluded.status,
         activated_at = COALESCE(campaign_policy_versions.activated_at, excluded.activated_at)`
      )
      .run(input.campaignId, input.version, input.status, input.activatedAt ?? null);
  }
}
