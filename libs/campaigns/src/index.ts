// Public API of the campaigns library. Code outside libs/campaigns/ imports only from here.
// It exports the module, its ports (as values: they are injection tokens), the commands and
// queries other projects dispatch, the data types, pure functions, and the tool class, a provider
// of the module that play registers. Only the module binds the adapters, so no `Drizzle*` or
// file-system class is exported; specs import them from the `testing` entry point.
export { CampaignsModule } from './campaigns.module';
export {
  CampaignRepository,
  type CampaignInput,
  type SetActivePolicyInput
} from './application/ports/campaign.repository';
export { CampaignPolicyFiles } from './application/ports/campaign-policy-files.port';
export { CanonRepository, type PromoteCanonEntryInput } from './application/ports/canon.repository';
export { CheckpointRepository } from './application/ports/checkpoint.repository';
export {
  PolicyVersionRepository,
  type ActivatePolicyVersionInput,
  type UpsertPolicyVersionInput
} from './application/ports/policy-version.repository';
export { SessionRepository, type EnsureSessionInput } from './application/ports/session.repository';
export { ActivatePolicyVersionCommand } from './application/commands/activate-policy-version.command';
export {
  CreateCampaignCommand,
  type CreateCampaignInput
} from './application/commands/create-campaign.command';
export { DraftPolicyVersionCommand } from './application/commands/draft-policy-version.command';
export { EndSessionCommand } from './application/commands/end-session.command';
export { EnsureCampaignCommand } from './application/commands/ensure-campaign.command';
export { EnsureSessionCommand } from './application/commands/ensure-session.command';
export { SaveCheckpointCommand } from './application/commands/save-checkpoint.command';
export {
  StartSessionCommand,
  type StartedSession
} from './application/commands/start-session.command';
export {
  UpdateRecapCommand,
  type RecapExchange
} from './application/commands/update-recap.command';
export {
  WriteCampaignDraftCommand,
  type CampaignDraft,
  type WriteCampaignDraftInput,
  type WrittenCampaignDraft
} from './application/commands/write-campaign-draft.command';
export { DiffPolicyVersionsQuery } from './application/queries/diff-policy-versions.query';
export { GetActivePolicyQuery } from './application/queries/get-active-policy.query';
export { GetCampaignQuery } from './application/queries/get-campaign.query';
export { GetSceneStateQuery } from './application/queries/get-scene-state.query';
export { GetOpenSessionQuery } from './application/queries/get-open-session.query';
export { GetSessionQuery } from './application/queries/get-session.query';
export { ListCampaignsQuery } from './application/queries/list-campaigns.query';
export type { NewCampaign } from './domain/campaign';
export type { CampaignRecord } from './domain/campaign.types';
export type { CanonEntry } from './domain/canon.types';
export type { NewCheckpoint } from './domain/checkpoint.types';
export type { PolicyVersionRow, PolicyVersionStatus } from './domain/policy/policy-version.types';
export type { CampaignListing } from './domain/read-models/campaign-listing.read-model';
export type { SessionRecord } from './domain/session.types';
export { buildCampaignDir, toDirectoryUrl } from './infrastructure/campaign-files';
export type { PolicyDiffEntry } from './domain/policy/policy-diff';
export { buildGmEnginePolicy, buildGmPolicySummary } from './domain/policy/policy-summary';
export type { CampaignPolicy, GmEnginePolicy, GmPolicySummary } from './domain/policy/policy.types';
export { campaignPolicySchema } from './domain/policy/policy.types';
export { SETTABLE_POLICY_PATHS } from './domain/policy/policy-change';
export type { PolicyChangeGuard } from './domain/policy/policy-change-guard';
export { InvalidPolicyChangeError } from './domain/invalid-policy-change.error';
export { listCheckpointLabels, listRecentDialogue } from './application/session-records';
export type { SceneState } from './domain/scene.types';
export { playModeSchema } from './domain/play-mode.types';
export type { PlayMode } from './domain/play-mode.types';
export { SceneTools } from './presenters/mcp/scene.tools';
