// Public API of the campaign domain. Code outside src/domains/campaign/ imports only from here.
export { buildCampaignDir, ensureCampaignPolicyFile, toDirectoryUrl } from './campaign-files.js';
export { createCampaignRepository } from './campaign-repository.js';
export { createCanonRepository } from './canon-repository.js';
export { createCheckpointService } from './checkpoints.js';
export { createStudioService } from './drafts/studio-service.js';
export type { PolicyDiffEntry } from './policy/policy-diff.js';
export { loadCampaignPolicy } from './policy/policy-loader.js';
export { createPolicyService } from './policy/policy-service.js';
export { buildGmEnginePolicy, buildGmPolicySummary } from './policy/policy-summary.js';
export { createPolicyVersionRepository } from './policy/policy-version-repository.js';
export type { GmEnginePolicy, GmPolicySummary } from './policy/types.js';
export { createSessionRepository } from './sessions/session-repository.js';
export type { SessionRepository } from './sessions/session-repository.js';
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
