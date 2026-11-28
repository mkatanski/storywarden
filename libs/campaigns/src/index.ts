// Public API of the campaigns library. Code outside libs/campaigns/ imports only from here.
// It exports the module, its ports (as values: they are injection tokens), the injectable services,
// the data types, pure functions, and the tool class, a provider of the module that play
// registers. Only the module binds the adapters, so no `Drizzle*` or file-system class is exported; specs import them
// from the `testing` entry point.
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
export { CheckpointService } from './application/checkpoint.service';
export { PolicyService } from './application/policy.service';
export { StudioService } from './application/studio.service';
export type {
  CampaignDraft,
  GenerateCampaignDraft,
  GenerateCampaignInput,
  GeneratedCampaign
} from './application/studio.service';
export type { CampaignRecord } from './domain/campaign.types';
export type { CanonEntry } from './domain/canon.types';
export type { CheckpointSummary } from './domain/checkpoint.types';
export type { PolicyVersionRow, PolicyVersionStatus } from './domain/policy/policy-version.types';
export type { SessionRecord } from './domain/session.types';
export { buildCampaignDir, toDirectoryUrl } from './infrastructure/campaign-files';
export type { PolicyDiffEntry } from './domain/policy/policy-diff';
export { loadCampaignPolicy } from './infrastructure/campaign-policy.loader';
export { buildGmEnginePolicy, buildGmPolicySummary } from './domain/policy/policy-summary';
export type { GmEnginePolicy, GmPolicySummary } from './domain/policy/policy.types';
export {
  DEFAULT_SCENE_STATE,
  appendRecap,
  coerceSceneState,
  listCheckpointLabels,
  listRecentDialogue
} from './application/session-records';
export type { SceneState } from './domain/scene.types';
export { playModeSchema } from './domain/play-mode.types';
export type { PlayMode } from './domain/play-mode.types';
export { SceneTools } from './presenters/mcp/scene.tools';
