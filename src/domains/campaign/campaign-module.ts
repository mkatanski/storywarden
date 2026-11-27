import type { GameDb } from '#infra/db/database.js';
import { SqliteCampaignRepository, type CampaignRepository } from './campaign-repository.js';
import { SqliteCanonRepository, type CanonRepository } from './canon-repository.js';
import { SqliteCheckpointService, type CheckpointService } from './checkpoints.js';
import {
  SqlitePolicyVersionRepository,
  type PolicyVersionRepository
} from './policy/policy-version-repository.js';
import { SqliteSessionRepository, type SessionRepository } from './sessions/session-repository.js';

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
