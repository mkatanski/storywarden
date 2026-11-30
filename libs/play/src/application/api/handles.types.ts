import type { CharacterSummary } from '@storywarden/characters';
import type { TurnExplanationDossier } from '@storywarden/audit';
import type { PlayMode, PolicyDiffEntry } from '@storywarden/campaigns';
import type {
  CampaignNotFound,
  EmptyCampaignName,
  NoActiveDraft,
  NoCharacters,
  NoOpenSession,
  NoPlayableCharacter,
  SystemNotInstalled,
  UseCaseResult
} from './results.types';
import type {
  ActivePolicyView,
  AuditEntry,
  CampaignDraftResult,
  CampaignInfo,
  CampaignSummary,
  CharacterDraftView,
  CheckpointInfo,
  DraftChoiceOutcome,
  Narration,
  RuleHit,
  SessionEndResult,
  SessionInfo,
  SystemSummary
} from './views.types';

export type CampaignCharacters = {
  list(): Promise<CharacterSummary[]>;
  hasPlayableCharacter(): Promise<boolean>;
  activeDraft(): CharacterDraftView | null;
  importTemplate(templateId: string): Promise<{ characterId: string }>;
  startDraft(seedPrompt: string): Promise<CharacterDraftView>;
  choose(selection: string): Promise<UseCaseResult<DraftChoiceOutcome, NoActiveDraft>>;
  exportFirst(): Promise<UseCaseResult<{ characterId: string; filePath: string }, NoCharacters>>;
  reloadFirst(): Promise<UseCaseResult<{ characterId: string; displayName: string }, NoCharacters>>;
};
export type SessionPolicy = {
  show(): Promise<ActivePolicyView>;
  diff(fromVersion: number, toVersion: number): Promise<PolicyDiffEntry[]>;
  set(path: string, rawValue: string): Promise<{ version: number }>;
  activate(version: number): Promise<{ version: number }>;
};
export type SessionHandle = {
  readonly campaign: CampaignInfo;
  readonly session: SessionInfo;
  readonly characters: CampaignCharacters;
  readonly policy: SessionPolicy;
  runGmTurn(text: string): Promise<Narration>;
  searchRules(query: string): Promise<RuleHit | null>;
  saveCheckpoint(label: string): Promise<CheckpointInfo>;
  getAudit(): Promise<AuditEntry[]>;
  explainTurn(selector: string): Promise<TurnExplanationDossier | null>;
  draftCampaign(theme: string): Promise<CampaignDraftResult>;
  end(): Promise<SessionEndResult>;
};
export type SessionOpened = { session: SessionHandle; opening: Narration };
export type CampaignOnboarding = {
  readonly campaign: CampaignInfo;
  readonly characters: CampaignCharacters;
  startSession(): Promise<UseCaseResult<SessionOpened, NoPlayableCharacter>>;
};
export type ResumeOutcome =
  | { kind: 'onboarding'; onboarding: CampaignOnboarding }
  | { kind: 'session'; session: SessionHandle; opening: Narration };
export type CreateCampaignInput = {
  systemId: string;
  systemVersion: string;
  name: string;
  playMode: PlayMode;
};
export type Storywarden = {
  listSystems(): Promise<SystemSummary[]>;
  listCampaigns(): Promise<CampaignSummary[]>;
  createCampaign(
    input: CreateCampaignInput
  ): Promise<UseCaseResult<CampaignOnboarding, SystemNotInstalled | EmptyCampaignName>>;
  resumeCampaign(campaignId: string): Promise<UseCaseResult<ResumeOutcome, CampaignNotFound>>;
  endSessionWithoutWrapUp(
    campaignId: string
  ): Promise<UseCaseResult<SessionInfo, CampaignNotFound | NoOpenSession>>;
};
