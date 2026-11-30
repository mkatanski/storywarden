import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { ActivatePolicyVersionHandler } from './application/commands/activate-policy-version.handler';
import { CreateCampaignHandler } from './application/commands/create-campaign.handler';
import { DraftPolicyVersionHandler } from './application/commands/draft-policy-version.handler';
import { EndSessionHandler } from './application/commands/end-session.handler';
import { EnsureCampaignHandler } from './application/commands/ensure-campaign.handler';
import { EnsureSessionHandler } from './application/commands/ensure-session.handler';
import { SaveCheckpointHandler } from './application/commands/save-checkpoint.handler';
import { StartSessionHandler } from './application/commands/start-session.handler';
import { UpdateRecapHandler } from './application/commands/update-recap.handler';
import { UpdateSceneHandler } from './application/commands/update-scene.handler';
import { WriteCampaignDraftHandler } from './application/commands/write-campaign-draft.handler';
import { CampaignPolicyFiles } from './application/ports/campaign-policy-files.port';
import { CampaignRepository } from './application/ports/campaign.repository';
import { CanonRepository } from './application/ports/canon.repository';
import { CheckpointRepository } from './application/ports/checkpoint.repository';
import { PolicyVersionRepository } from './application/ports/policy-version.repository';
import { SessionRepository } from './application/ports/session.repository';
import { DiffPolicyVersionsHandler } from './application/queries/diff-policy-versions.handler';
import { GetActivePolicyHandler } from './application/queries/get-active-policy.handler';
import { GetCampaignHandler } from './application/queries/get-campaign.handler';
import { GetCheckpointHandler } from './application/queries/get-checkpoint.handler';
import { GetOpenSessionHandler } from './application/queries/get-open-session.handler';
import { GetSceneStateHandler } from './application/queries/get-scene-state.handler';
import { GetSessionHandler } from './application/queries/get-session.handler';
import { ListCampaignsHandler } from './application/queries/list-campaigns.handler';
import { FileSystemCampaignPolicyFiles } from './infrastructure/file-system-campaign-policy-files';
import { DrizzleCampaignRepository } from './infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCanonRepository } from './infrastructure/persistence/drizzle-canon.repository';
import { DrizzleCheckpointRepository } from './infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzlePolicyVersionRepository } from './infrastructure/persistence/drizzle-policy-version.repository';
import { DrizzleSessionRepository } from './infrastructure/persistence/drizzle-session.repository';
import { SceneTools } from './presenters/mcp/scene.tools';

/**
 * The campaigns context: every campaign, pinned to one system module version, its canon, policy
 * versions and policy files, its sessions with their recaps and scenes, and the checkpoints saved
 * during play; and the scene tools. Every write is a command and every read another context asks
 * for is a query, whose handlers the buses of the root module's `CqrsModule` find here: creating
 * and ensuring a campaign, drafting and activating a policy version, starting, ensuring and ending
 * a session, updating its scene and its recap, saving a checkpoint, and writing a campaign draft
 * into canon.
 */
@Module({
  // Policy changes, scene updates and saved checkpoints are recorded in the event log; a checkpoint
  // holds the campaign's party, as the character scope lists it.
  imports: [AuditModule, CharactersModule],
  providers: [
    { provide: CampaignRepository, useClass: DrizzleCampaignRepository },
    { provide: CanonRepository, useClass: DrizzleCanonRepository },
    { provide: SessionRepository, useClass: DrizzleSessionRepository },
    { provide: PolicyVersionRepository, useClass: DrizzlePolicyVersionRepository },
    { provide: CheckpointRepository, useClass: DrizzleCheckpointRepository },
    { provide: CampaignPolicyFiles, useClass: FileSystemCampaignPolicyFiles },
    CreateCampaignHandler,
    EnsureCampaignHandler,
    DraftPolicyVersionHandler,
    ActivatePolicyVersionHandler,
    StartSessionHandler,
    EnsureSessionHandler,
    EndSessionHandler,
    UpdateSceneHandler,
    UpdateRecapHandler,
    SaveCheckpointHandler,
    WriteCampaignDraftHandler,
    GetCampaignHandler,
    ListCampaignsHandler,
    GetActivePolicyHandler,
    DiffPolicyVersionsHandler,
    GetSessionHandler,
    GetOpenSessionHandler,
    GetSceneStateHandler,
    GetCheckpointHandler,
    SceneTools
  ],
  exports: [
    CampaignRepository,
    CanonRepository,
    SessionRepository,
    PolicyVersionRepository,
    CampaignPolicyFiles,
    CheckpointRepository,
    SceneTools
  ]
})
export class CampaignsModule {}
