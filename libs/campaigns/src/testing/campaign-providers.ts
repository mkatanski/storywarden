import type { DatabaseOptions, DrizzleDatabase } from '@storywarden/core/database';
import { FileSystemCampaignPolicyFiles } from '../infrastructure/file-system-campaign-policy-files';
import { DrizzleCampaignRepository } from '../infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCanonRepository } from '../infrastructure/persistence/drizzle-canon.repository';
import { DrizzleCheckpointRepository } from '../infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzlePolicyVersionRepository } from '../infrastructure/persistence/drizzle-policy-version.repository';
import { DrizzleSessionRepository } from '../infrastructure/persistence/drizzle-session.repository';

/** What the adapters of `CampaignsModule` take from the application: the Drizzle client on the database. */
export type CampaignProviderInputs = {
  drizzle: DrizzleDatabase;
  /** Its folder is the data directory the policy files live in. */
  databaseOptions: DatabaseOptions;
};

/**
 * The repositories and the policy files `CampaignsModule` binds its ports to, built with `new`, for
 * specs without an application context that seed or read campaigns. The handlers run on the buses
 * of an application context, or of `openCampaigns`.
 */
export function createCampaignProviders(inputs: CampaignProviderInputs) {
  const { drizzle } = inputs;

  return {
    campaigns: new DrizzleCampaignRepository(drizzle),
    canon: new DrizzleCanonRepository(drizzle),
    sessions: new DrizzleSessionRepository(drizzle),
    policyVersions: new DrizzlePolicyVersionRepository(drizzle),
    checkpoints: new DrizzleCheckpointRepository(drizzle),
    policyFiles: new FileSystemCampaignPolicyFiles(inputs.databaseOptions)
  };
}

/** The providers `createCampaignProviders` builds. */
export type CampaignProviders = ReturnType<typeof createCampaignProviders>;
