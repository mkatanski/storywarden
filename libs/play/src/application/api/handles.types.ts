import type { CharacterSummary } from '@storywarden/characters';
import type { TurnExplanationDossier } from '@storywarden/audit';
import type { PlayMode, PolicyDiffEntry } from '@storywarden/campaigns';
import type {
  CampaignNotFound,
  EmptyCampaignName,
  NoActiveDraft,
  NoCharacters,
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
  list(): CharacterSummary[];
  hasPlayableCharacter(): boolean;
  activeDraft(): CharacterDraftView | null;
  importTemplate(templateId: string): { characterId: string };
  startDraft(seedPrompt: string): Promise<CharacterDraftView>;
  choose(selection: string): Promise<UseCaseResult<DraftChoiceOutcome, NoActiveDraft>>;
  exportFirst(): UseCaseResult<{ characterId: string; filePath: string }, NoCharacters>;
  reloadFirst(): UseCaseResult<{ characterId: string; displayName: string }, NoCharacters>;
};
export type SessionPolicy = {
  show(): ActivePolicyView;
  diff(fromVersion: number, toVersion: number): PolicyDiffEntry[];
  set(path: string, rawValue: string): { version: number };
  activate(version: number): { version: number };
};
export type SessionHandle = {
  readonly campaign: CampaignInfo;
  readonly session: SessionInfo;
  readonly characters: CampaignCharacters;
  readonly policy: SessionPolicy;
  runGmTurn(text: string): Promise<Narration>;
  searchRules(query: string): RuleHit | null;
  saveCheckpoint(label: string): Promise<CheckpointInfo>;
  getAudit(): AuditEntry[];
  explainTurn(selector: string): TurnExplanationDossier | null;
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
  listSystems(): SystemSummary[];
  listCampaigns(): CampaignSummary[];
  createCampaign(
    input: CreateCampaignInput
  ): UseCaseResult<CampaignOnboarding, SystemNotInstalled | EmptyCampaignName>;
  resumeCampaign(campaignId: string): Promise<UseCaseResult<ResumeOutcome, CampaignNotFound>>;
  /** Releases the database connection and the agent runtime that every handle shares. */
  dispose(): Promise<void>;
};
