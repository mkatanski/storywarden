import type { createLiveSession } from '../bootstrap.js';
import type { CampaignServices } from '../campaign-services.js';
import type { EnvInput } from '#infra/config/env.js';
import type { PlayMode } from '#domains/campaign/types.js';
import type { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import type { SessionRepository } from '#domains/campaign/sessions/session-repository.js';

type LiveSessionOptions = NonNullable<Parameters<typeof createLiveSession>[1]>;

export type ShellOptions = {
  advancementDerivedStateLookup?: LiveSessionOptions['advancementDerivedStateLookup'];
  generateCharacterSuggestion?: LiveSessionOptions['generateCharacterSuggestion'];
  generateDraft?: LiveSessionOptions['generateDraft'];
  runNarration?: LiveSessionOptions['runNarration'];
  runLifecycleNarration?: LiveSessionOptions['runLifecycleNarration'];
};

export type ShellResponse = {
  output: string;
};

export type AttachedSession = ReturnType<typeof createLiveSession>;
export type CharacterDraft = Awaited<ReturnType<CampaignServices['creationService']['startDraft']>>;
export type CampaignRepository = ReturnType<typeof createCampaignRepository>;

/** Each step of the guided `/campaign create` flow, keyed by its `step` name. */
export type CreateCampaignStepMap = {
  system: { kind: 'campaign_create'; step: 'system' };
  name: {
    kind: 'campaign_create';
    step: 'name';
    systemId: string;
    systemVersion: string;
  };
  play_mode: {
    kind: 'campaign_create';
    step: 'play_mode';
    systemId: string;
    systemVersion: string;
    campaignName: string;
  };
  character: {
    kind: 'campaign_create';
    step: 'character';
    campaignId: string;
    campaignName: string;
    playMode: PlayMode;
    services: CampaignServices;
    activeDraft: CharacterDraft | null;
  };
};

export type CreateCampaignStep = keyof CreateCampaignStepMap;
export type CreateCampaignState = CreateCampaignStepMap[CreateCampaignStep];
export type CharacterStepState = CreateCampaignStepMap['character'];

/** The shell's mutable state, shared by every command handler. */
export type ShellState = {
  activeCampaignId: string | null;
  activeSessionId: string | null;
  attachedSession: AttachedSession | null;
  onboarding: CreateCampaignState | null;
};

/** Shell state while campaign onboarding waits for the first playable character. */
export type CharacterStepShellState = ShellState & { onboarding: CharacterStepState };

/** Configuration, repositories and mutable state of one shell instance. */
export type ShellContext = {
  env: EnvInput;
  options: ShellOptions;
  dataDir: string;
  campaigns: CampaignRepository;
  sessions: SessionRepository;
  state: ShellState;
};

export type Phase =
  | 'idle'
  | 'campaign_create:system'
  | 'campaign_create:name'
  | 'campaign_create:play_mode'
  | 'campaign_create:character'
  | 'session';

export type ShellViewState = {
  phase: Phase;
  activeCampaign: { id: string; name: string } | undefined;
  activeSession: { id: string; title: string } | undefined;
  systemModule: { id: string; version: string } | undefined;
  playMode: PlayMode | undefined;
  onboardingStep: string | undefined;
};
