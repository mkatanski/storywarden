import { randomUUID } from 'node:crypto';
import { campaigns, runStatement, type DrizzleDb } from '@storywarden/core/database';
import type { CampaignInput } from '../../../application/ports/campaign.repository';
import { DEFAULT_CAMPAIGN_LOCALE, FIRST_POLICY_VERSION } from '../../../domain/campaign';

/**
 * The campaign inserts. `DrizzleCampaignRepository` runs each in one transaction with the seed of
 * the campaign's active policy version.
 */
export class CampaignCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Inserts the campaign unless its id already exists, and returns the id. */
  ensureCampaign(input: CampaignInput): string {
    const id = input.id ?? randomUUID();

    runStatement(
      this.db
        .insert(campaigns)
        .values(this.campaignRow(id, input))
        .onConflictDoNothing({ target: campaigns.id })
    );

    return id;
  }

  /** Inserts a campaign under the input's id, or a new one, and returns the id. */
  createCampaign(input: CampaignInput): string {
    const id = input.id ?? randomUUID();

    runStatement(this.db.insert(campaigns).values(this.campaignRow(id, input)));

    return id;
  }

  private campaignRow(id: string, input: CampaignInput) {
    return {
      id,
      name: input.name,
      playMode: input.playMode,
      systemModuleId: input.systemModuleId,
      systemModuleVersion: input.systemModuleVersion,
      locale: input.locale ?? DEFAULT_CAMPAIGN_LOCALE,
      activePolicyVersion: input.activePolicyVersion ?? FIRST_POLICY_VERSION
    };
  }
}
