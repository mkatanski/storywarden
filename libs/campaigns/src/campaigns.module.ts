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
import { DrizzleCampaignRepository } from './infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCanonRepository } from './infrastructure/persistence/drizzle-canon.repository';
import { DrizzleCheckpointRepository } from './infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzlePolicyVersionRepository } from './infrastructure/persistence/drizzle-policy-version.repository';
import { DrizzleSessionRepository } from './infrastructure/persistence/drizzle-session.repository';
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
    { provide: CampaignRepository, useClass: DrizzleCampaignRepository },
    { provide: CanonRepository, useClass: DrizzleCanonRepository },
    { provide: SessionRepository, useClass: DrizzleSessionRepository },
    { provide: PolicyVersionRepository, useClass: DrizzlePolicyVersionRepository },
    { provide: CheckpointRepository, useClass: DrizzleCheckpointRepository },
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
