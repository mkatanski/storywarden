import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  campaignPolicyVersions,
  campaigns,
  runStatement,
  selectExists,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';
import type { PolicyVersionStatus } from '../../../domain/policy/policy-version.types';
import { PolicyVersionNotFoundError } from '../../../domain/policy-version-not-found.error';
import type {
  ActivatePolicyVersionInput,
  UpsertPolicyVersionInput
} from '../../../application/ports/policy-version.repository';

export type UpsertInactivePolicyVersionInput = {
  campaignId: string;
  version: number;
  status: Exclude<PolicyVersionStatus, 'active'>;
  activatedAt?: string;
};

/** The columns of a campaign row that its active policy version sets. */
type ActivePolicyColumns = { activePolicyVersion: number; locale?: string };

const activePolicyVersionRow = {
  label: 'campaign active policy version',
  row: z.object({ activePolicyVersion: z.number().int() })
};

/**
 * The policy version writes. Each method runs inside the transaction that
 * `DrizzlePolicyVersionRepository` opens.
 */
export class PolicyVersionCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Supersedes the other active rows, upserts this one and points the campaign at it. */
  upsertActive(input: UpsertPolicyVersionInput): void {
    this.supersedeOtherActiveVersions(input.campaignId, input.version);

    runStatement(
      this.db
        .insert(campaignPolicyVersions)
        .values({
          campaignId: input.campaignId,
          version: input.version,
          status: input.status,
          activatedAt: input.activatedAt ?? null
        })
        .onConflictDoUpdate({
          target: [campaignPolicyVersions.campaignId, campaignPolicyVersions.version],
          set: {
            status: sql`excluded.status`,
            activatedAt: sql`COALESCE(excluded.activated_at, ${campaignPolicyVersions.activatedAt})`
          }
        })
    );

    this.pointCampaignAt(input.campaignId, { activePolicyVersion: input.version });
  }

  /**
   * Activates an existing row, supersedes the other active rows, and points the campaign at it
   * with the locale of its policy.
   */
  activate(input: ActivatePolicyVersionInput): void {
    const policyVersionExists = selectExists(
      this.db
        .select({ found: sql`1` })
        .from(campaignPolicyVersions)
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, input.campaignId),
            eq(campaignPolicyVersions.version, input.version)
          )
        )
    );

    if (!policyVersionExists) {
      throw new PolicyVersionNotFoundError(input.campaignId, input.version);
    }

    this.supersedeOtherActiveVersions(input.campaignId, input.version);

    const result = runStatement(
      this.db
        .update(campaignPolicyVersions)
        .set({ status: 'active', activatedAt: input.activatedAt })
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, input.campaignId),
            eq(campaignPolicyVersions.version, input.version)
          )
        )
    );

    if (Number(result.changes) !== 1) {
      throw new Error(
        `Failed to activate policy version ${input.version} for campaign ${input.campaignId}`
      );
    }

    this.pointCampaignAt(input.campaignId, {
      activePolicyVersion: input.version,
      locale: input.locale
    });
  }

  /** Upserts a draft or superseded row; refuses to demote the campaign's active version. */
  upsertInactive(input: UpsertInactivePolicyVersionInput): void {
    const campaign = selectRow(
      this.db
        .select({ activePolicyVersion: campaigns.activePolicyVersion })
        .from(campaigns)
        .where(eq(campaigns.id, input.campaignId)),
      activePolicyVersionRow
    );

    if (!campaign) {
      throw new Error(`Cannot upsert policy version for missing campaign ${input.campaignId}`);
    }

    if (campaign.activePolicyVersion === input.version) {
      throw new Error(
        `Cannot mark active policy version ${input.version} as ${input.status} for campaign ${input.campaignId}`
      );
    }

    runStatement(
      this.db
        .insert(campaignPolicyVersions)
        .values({
          campaignId: input.campaignId,
          version: input.version,
          status: input.status,
          activatedAt: input.activatedAt ?? null
        })
        .onConflictDoUpdate({
          target: [campaignPolicyVersions.campaignId, campaignPolicyVersions.version],
          set: {
            status: sql`excluded.status`,
            activatedAt: sql`COALESCE(${campaignPolicyVersions.activatedAt}, excluded.activated_at)`
          }
        })
    );
  }

  private supersedeOtherActiveVersions(campaignId: string, version: number): void {
    runStatement(
      this.db
        .update(campaignPolicyVersions)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(campaignPolicyVersions.campaignId, campaignId),
            ne(campaignPolicyVersions.version, version),
            eq(campaignPolicyVersions.status, 'active')
          )
        )
    );
  }

  /** Sets the campaign's active policy version, and its locale when an activation names one. */
  private pointCampaignAt(campaignId: string, activePolicy: ActivePolicyColumns): void {
    const result = runStatement(
      this.db.update(campaigns).set(activePolicy).where(eq(campaigns.id, campaignId))
    );

    if (Number(result.changes) !== 1) {
      throw new Error(
        `Cannot activate policy version ${activePolicy.activePolicyVersion} for missing campaign ${campaignId}`
      );
    }
  }
}
