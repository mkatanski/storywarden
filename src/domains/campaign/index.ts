// Public API of the campaign domain. Code outside src/domains/campaign/ imports only from here.
// It exports the modules, the interfaces and data types, the service classes as types, and pure
// functions. Only the modules construct the classes, so no `Sqlite*` class is exported. The one
// exception is `StudioService`, which the local studio use case still constructs on a database of
// its own; it moves into a module when the studio shares the process's storage.
export { buildCampaignDir, ensureCampaignPolicyFile, toDirectoryUrl } from './campaign-files.js';
export { CampaignModule } from './campaign-module.js';
export type {
  CampaignInput,
  CampaignRecord,
  CampaignRepository,
  SetActivePolicyInput
} from './campaign-repository.js';
export { CampaignSessionModule } from './campaign-session-module.js';
export type { CampaignSessionScope } from './campaign-session-module.js';
export type { CanonEntry, CanonRepository, PromoteCanonEntryInput } from './canon-repository.js';
export type { CheckpointService, CheckpointSummary } from './checkpoints.js';
export { StudioService } from './drafts/studio-service.js';
export type { StudioServiceDeps } from './drafts/studio-service.js';
export type { PolicyDiffEntry } from './policy/policy-diff.js';
export { loadCampaignPolicy } from './policy/policy-loader.js';
export type { PolicyService, PolicyServiceDeps } from './policy/policy-service.js';
export { buildGmEnginePolicy, buildGmPolicySummary } from './policy/policy-summary.js';
export type {
  ActivatePolicyVersionInput,
  PolicyVersionRepository,
  PolicyVersionRow,
  PolicyVersionStatus,
  UpsertPolicyVersionInput
} from './policy/policy-version-repository.js';
export type { GmEnginePolicy, GmPolicySummary } from './policy/types.js';
export type {
  EnsureSessionInput,
  SessionRecord,
  SessionRepository
} from './sessions/session-repository.js';
export {
  DEFAULT_SCENE_STATE,
  appendRecap,
  buildCheckpointSnapshot,
  coerceSceneState,
  listCheckpointLabels,
  listRecentDialogue
} from './sessions/support.js';
export type { SceneState } from './sessions/types.js';
export { playModeSchema } from './types.js';
export type { PlayMode } from './types.js';
