// Public API of the campaigns library. Code outside libs/campaigns/ imports only from here.
// It exports the modules, the interfaces and data types, the service classes as types, pure
// functions, and the tool class that play's tools module builds. Only the modules construct the
// other classes, so no `Sqlite*` class is exported; specs import them from the `testing` entry
// point.
export {
  buildCampaignDir,
  ensureCampaignPolicyFile,
  toDirectoryUrl
} from './infrastructure/campaign-files';
export { CampaignModule } from './campaigns.module';
export type {
  CampaignInput,
  CampaignRecord,
  CampaignRepository,
  SetActivePolicyInput
} from './infrastructure/persistence/sqlite-campaign.repository';
export { CampaignSessionModule } from './campaigns-session.module';
export type { CampaignSessionScope } from './campaigns-session.module';
export { CampaignStudioModule } from './campaign-studio.module';
export type { CampaignStudioScope } from './campaign-studio.module';
export type {
  CanonEntry,
  CanonRepository,
  PromoteCanonEntryInput
} from './infrastructure/persistence/sqlite-canon.repository';
export type {
  CheckpointService,
  CheckpointSummary
} from './infrastructure/persistence/sqlite-checkpoint.repository';
export type { StudioService, StudioServiceDeps } from './application/studio.service';
export type { PolicyDiffEntry } from './domain/policy/policy-diff';
export { loadCampaignPolicy } from './infrastructure/campaign-policy.loader';
export type { PolicyService, PolicyServiceDeps } from './application/policy.service';
export { buildGmEnginePolicy, buildGmPolicySummary } from './domain/policy/policy-summary';
export type {
  ActivatePolicyVersionInput,
  PolicyVersionRepository,
  PolicyVersionRow,
  PolicyVersionStatus,
  UpsertPolicyVersionInput
} from './infrastructure/persistence/sqlite-policy-version.repository';
export type { GmEnginePolicy, GmPolicySummary } from './domain/policy/policy.types';
export type {
  EnsureSessionInput,
  SessionRecord,
  SessionRepository
} from './infrastructure/persistence/sqlite-session.repository';
export {
  DEFAULT_SCENE_STATE,
  appendRecap,
  buildCheckpointSnapshot,
  coerceSceneState,
  listCheckpointLabels,
  listRecentDialogue
} from './application/session-records';
export type { SceneState } from './domain/scene.types';
export { playModeSchema } from './domain/play-mode.types';
export type { PlayMode } from './domain/play-mode.types';
export { SceneTools } from './presenters/mcp/scene.tools';
