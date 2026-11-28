import type { GameDb } from '@storywarden/core/database';
import {
  SqliteCampaignRepository,
  type CampaignRepository
} from './infrastructure/persistence/sqlite-campaign.repository';
import {
  SqliteCanonRepository,
  type CanonRepository
} from './infrastructure/persistence/sqlite-canon.repository';
import {
  SqliteCheckpointService,
  type CheckpointService
} from './infrastructure/persistence/sqlite-checkpoint.repository';
import {
  SqlitePolicyVersionRepository,
  type PolicyVersionRepository
} from './infrastructure/persistence/sqlite-policy-version.repository';
import {
  SqliteSessionRepository,
  type SessionRepository
} from './infrastructure/persistence/sqlite-session.repository';

/**
 * The campaign domain at app scope: the campaigns, their canon, policy versions and sessions, and
 * the saved checkpoints, in one database.
 */
export class CampaignModule {
  readonly campaigns: CampaignRepository;
  readonly canon: CanonRepository;
  readonly sessions: SessionRepository;
  readonly policyVersions: PolicyVersionRepository;
  readonly checkpoints: CheckpointService;

  constructor(db: GameDb) {
    this.campaigns = new SqliteCampaignRepository(db);
    this.canon = new SqliteCanonRepository(db);
    this.sessions = new SqliteSessionRepository(db);
    this.policyVersions = new SqlitePolicyVersionRepository(db);
    this.checkpoints = new SqliteCheckpointService(db);
  }
}
