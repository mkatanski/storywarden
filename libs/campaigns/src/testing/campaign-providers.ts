import type { DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import type { EventLogRepository } from '@storywarden/audit';
import type { CharacterScope } from '@storywarden/characters';
import { CheckpointService } from '../application/checkpoint.service';
import { PolicyService } from '../application/policy.service';
import { StudioService } from '../application/studio.service';
import { FileSystemCampaignPolicyFiles } from '../infrastructure/file-system-campaign-policy-files';
import { SqliteCampaignRepository } from '../infrastructure/persistence/sqlite-campaign.repository';
import { SqliteCanonRepository } from '../infrastructure/persistence/sqlite-canon.repository';
import { SqliteCheckpointRepository } from '../infrastructure/persistence/sqlite-checkpoint.repository';
import { SqlitePolicyVersionRepository } from '../infrastructure/persistence/sqlite-policy-version.repository';
import { SqliteSessionRepository } from '../infrastructure/persistence/sqlite-session.repository';

/** What `CampaignsModule` takes from the application: the database, the event log, the characters. */
export type CampaignProviderInputs = {
  database: GameDatabase;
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
  const { database, eventLog } = inputs;
  const campaigns = new SqliteCampaignRepository(database);
  const canon = new SqliteCanonRepository(database);
  const sessions = new SqliteSessionRepository(database);
  const policyVersions = new SqlitePolicyVersionRepository(database);
  const checkpoints = new SqliteCheckpointRepository(database);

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
