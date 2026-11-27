// Public API of the campaign domain. Code outside src/domains/campaign/ imports only from here.
// It exports the interfaces and data types and pure functions. Until SW-66 adds the campaign
// modules, it also exports as values the classes that src/composition/ and src/use-cases/
// construct, the `Sqlite*` repositories included.
export { buildCampaignDir, ensureCampaignPolicyFile, toDirectoryUrl } from './campaign-files.js';
export { SqliteCampaignRepository } from './campaign-repository.js';
export type {
  CampaignInput,
  CampaignRecord,
  CampaignRepository,
  SetActivePolicyInput
} from './campaign-repository.js';
export { SqliteCanonRepository } from './canon-repository.js';
export type { CanonEntry, CanonRepository, PromoteCanonEntryInput } from './canon-repository.js';
export { SqliteCheckpointService } from './checkpoints.js';
export type { CheckpointService, CheckpointSummary } from './checkpoints.js';
export { StudioService } from './drafts/studio-service.js';
export type { StudioServiceDeps } from './drafts/studio-service.js';
export type { PolicyDiffEntry } from './policy/policy-diff.js';
export { loadCampaignPolicy } from './policy/policy-loader.js';
export { PolicyService } from './policy/policy-service.js';
export type { PolicyServiceDeps } from './policy/policy-service.js';
export { buildGmEnginePolicy, buildGmPolicySummary } from './policy/policy-summary.js';
export { SqlitePolicyVersionRepository } from './policy/policy-version-repository.js';
export type {
  ActivatePolicyVersionInput,
  PolicyVersionRepository,
  PolicyVersionRow,
  PolicyVersionStatus,
  UpsertPolicyVersionInput
} from './policy/policy-version-repository.js';
export type { GmEnginePolicy, GmPolicySummary } from './policy/types.js';
export { SqliteSessionRepository } from './sessions/session-repository.js';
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
