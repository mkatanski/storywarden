import type { DatabaseOptions, DrizzleDatabase } from '@storywarden/core/database';
import type { EventLogRepository } from '@storywarden/audit';
import type { CharacterScope } from '@storywarden/characters';
import { CheckpointService } from '../application/checkpoint.service';
import { PolicyService } from '../application/policy.service';
import { StudioService } from '../application/studio.service';
import { FileSystemCampaignPolicyFiles } from '../infrastructure/file-system-campaign-policy-files';
import { DrizzleCampaignRepository } from '../infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCanonRepository } from '../infrastructure/persistence/drizzle-canon.repository';
import { DrizzleCheckpointRepository } from '../infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzlePolicyVersionRepository } from '../infrastructure/persistence/drizzle-policy-version.repository';
import { DrizzleSessionRepository } from '../infrastructure/persistence/drizzle-session.repository';

/**
 * What `CampaignsModule` takes from the application: the Drizzle client on the database, the
 * event log, the characters.
 */
export type CampaignProviderInputs = {
  drizzle: DrizzleDatabase;
  /** Its folder is the data directory the policy files live in. */
  databaseOptions: DatabaseOptions;
  eventLog: EventLogRepository;
  characterScope: CharacterScope;
};

/**
 * Every provider of `CampaignsModule`, built with `new` in the order Nest resolves them, for specs
 * without an application context.
 */
export function createCampaignProviders(inputs: CampaignProviderInputs) {
  const { drizzle, eventLog } = inputs;
  const campaigns = new DrizzleCampaignRepository(drizzle);
  const canon = new DrizzleCanonRepository(drizzle);
  const sessions = new DrizzleSessionRepository(drizzle);
  const policyVersions = new DrizzlePolicyVersionRepository(drizzle);
  const checkpoints = new DrizzleCheckpointRepository(drizzle);

  return {
    campaigns,
    canon,
    sessions,
    policyVersions,
    checkpoints,
    policyService: new PolicyService(
      campaigns,
      policyVersions,
      eventLog,
      new FileSystemCampaignPolicyFiles(inputs.databaseOptions)
    ),
    studioService: new StudioService(canon),
    checkpointService: new CheckpointService(sessions, checkpoints, eventLog, inputs.characterScope)
  };
}

/** The providers `createCampaignProviders` builds. */
export type CampaignProviders = ReturnType<typeof createCampaignProviders>;
