import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { CheckpointService } from './application/checkpoint.service';
import { PolicyService } from './application/policy.service';
import { CampaignPolicyFiles } from './application/ports/campaign-policy-files.port';
import { CampaignRepository } from './application/ports/campaign.repository';
import { CanonRepository } from './application/ports/canon.repository';
import { CheckpointRepository } from './application/ports/checkpoint.repository';
import { PolicyVersionRepository } from './application/ports/policy-version.repository';
import { SessionRepository } from './application/ports/session.repository';
import { StudioService } from './application/studio.service';
import { FileSystemCampaignPolicyFiles } from './infrastructure/file-system-campaign-policy-files';
import { SqliteCampaignRepository } from './infrastructure/persistence/sqlite-campaign.repository';
import { SqliteCanonRepository } from './infrastructure/persistence/sqlite-canon.repository';
import { SqliteCheckpointRepository } from './infrastructure/persistence/sqlite-checkpoint.repository';
import { SqlitePolicyVersionRepository } from './infrastructure/persistence/sqlite-policy-version.repository';
import { SqliteSessionRepository } from './infrastructure/persistence/sqlite-session.repository';
import { SceneTools } from './presenters/mcp/scene.tools';

/**
 * The campaigns context: every campaign, its canon, policy versions and policy files, its
 * sessions with their recaps and scene states, and the checkpoints saved during play. Its services
 * are singletons that take the campaign or session of each call: the policy service, the studio
 * service that writes campaign drafts and promotes them to canon, and the checkpoint service; and
 * the scene tools.
 */
@Module({
  // Policy changes and saved checkpoints are recorded in the event log; a checkpoint holds the
  // campaign's party, as the character scope lists it.
  imports: [AuditModule, CharactersModule],
  providers: [
    { provide: CampaignRepository, useClass: SqliteCampaignRepository },
    { provide: CanonRepository, useClass: SqliteCanonRepository },
    { provide: SessionRepository, useClass: SqliteSessionRepository },
    { provide: PolicyVersionRepository, useClass: SqlitePolicyVersionRepository },
    { provide: CheckpointRepository, useClass: SqliteCheckpointRepository },
    { provide: CampaignPolicyFiles, useClass: FileSystemCampaignPolicyFiles },
    PolicyService,
    StudioService,
    CheckpointService,
    SceneTools
  ],
  exports: [
    CampaignRepository,
    CanonRepository,
    SessionRepository,
    PolicyVersionRepository,
    CampaignPolicyFiles,
    CheckpointRepository,
    PolicyService,
    StudioService,
    CheckpointService,
    SceneTools
  ]
})
export class CampaignsModule {}
