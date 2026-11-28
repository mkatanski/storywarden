import { randomUUID } from 'node:crypto';
import { campaigns, runStatement, type DrizzleDb } from '@storywarden/core/database';
import type { CampaignInput } from '../../../application/ports/campaign.repository';

const DEFAULT_LOCALE = 'en';
const DEFAULT_ACTIVE_POLICY_VERSION = 1;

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

  /** Inserts a campaign under a new id, and returns the id. */
  createCampaign(input: CampaignInput): string {
    const id = randomUUID();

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
      locale: input.locale ?? DEFAULT_LOCALE,
      activePolicyVersion: input.activePolicyVersion ?? DEFAULT_ACTIVE_POLICY_VERSION
    };
  }
}
