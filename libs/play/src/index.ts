export type { PlayModuleOptions } from './play.module';
export { StorywardenService } from './application/storywarden/storywarden.service';
export type { StorywardenOptions } from './application/storywarden/storywarden.types';
export type { AppPaths } from './application/api/app-paths.types';
// What an app resolves its paths with, for the TUI, which imports only play: the system modules
// installed with its bundle, and the machine its default data directory depends on.
export { bundledSystemsRoot } from '@storywarden/core/config';
export type { UserMachine } from '@storywarden/core/config';
export { parsePlayMode } from './application/api/play-modes';
export type {
  CampaignCharacters,
  CampaignOnboarding,
  CreateCampaignInput,
  ResumeOutcome,
  SessionHandle,
  SessionOpened,
  SessionPolicy,
  Storywarden
} from './application/api/handles.types';
export type {
  CampaignNotFound,
  EmptyCampaignName,
  NoActiveDraft,
  NoCharacters,
  NoOpenSession,
  NoPlayableCharacter,
  SystemNotInstalled,
  UseCaseResult
} from './application/api/results.types';
export type {
  ActivePolicyView,
  AuditEntry,
  CampaignDraftResult,
  CampaignInfo,
  CampaignSummary,
  CharacterDraftView,
  CharacterReloaded,
  CheckpointInfo,
  DraftChoiceOutcome,
  Narration,
  RuleHit,
  SessionEndResult,
  SessionInfo,
  SystemSummary
} from './application/api/views.types';
export type { AuditEventEntry, OwnerAuditEntry, TurnExplanationDossier } from '@storywarden/audit';
export type { CharacterSummary } from '@storywarden/characters';
export type {
  GmEnginePolicy,
  GmPolicySummary,
  PlayMode,
  PolicyDiffEntry
} from '@storywarden/campaigns';
// The root module the apps import, and what the MCP server app serves its clients with: the
// provider the module exports, and the server's instructions.
export { PlayModule } from './play.module';
export { HostToolRegistries } from './presenters/mcp/host-tool-registries';
export { HOST_SERVER_INSTRUCTIONS } from './presenters/mcp/gm-protocol';
