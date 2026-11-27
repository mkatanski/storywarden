// Public API of the campaign domain. Code outside src/domains/campaign/ imports only from here.
// It exports the interfaces and data types, the service classes as types, and pure functions.
// The `createX` factories are SW-65 migration wrappers; no `Sqlite*` class is exported.
export { buildCampaignDir, ensureCampaignPolicyFile, toDirectoryUrl } from './campaign-files.js';
export { createCampaignRepository } from './campaign-repository.js';
export type {
  CampaignInput,
  CampaignRecord,
  CampaignRepository,
  SetActivePolicyInput
} from './campaign-repository.js';
export { createCanonRepository } from './canon-repository.js';
export type { CanonEntry, CanonRepository, PromoteCanonEntryInput } from './canon-repository.js';
export { createCheckpointService } from './checkpoints.js';
export type { CheckpointService, CheckpointSummary } from './checkpoints.js';
export { createStudioService } from './drafts/studio-service.js';
export type { StudioService, StudioServiceDeps } from './drafts/studio-service.js';
export type { PolicyDiffEntry } from './policy/policy-diff.js';
export { loadCampaignPolicy } from './policy/policy-loader.js';
export { createPolicyService } from './policy/policy-service.js';
export type { PolicyService, PolicyServiceDeps } from './policy/policy-service.js';
export { buildGmEnginePolicy, buildGmPolicySummary } from './policy/policy-summary.js';
export { createPolicyVersionRepository } from './policy/policy-version-repository.js';
export type {
  ActivatePolicyVersionInput,
  PolicyVersionRepository,
  PolicyVersionRow,
  PolicyVersionStatus,
  UpsertPolicyVersionInput
} from './policy/policy-version-repository.js';
export type { GmEnginePolicy, GmPolicySummary } from './policy/types.js';
export { createSessionRepository } from './sessions/session-repository.js';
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
