import { COMMAND_CATALOG, type CommandSuggestion } from '../command-catalog.js';
import type {
  CampaignRepository,
  CreateCampaignState,
  Phase,
  ShellContext,
  ShellViewState
} from './types.js';

type ViewStateDeps = Pick<ShellContext, 'campaigns' | 'sessions' | 'state'>;
type Campaign = NonNullable<ReturnType<CampaignRepository['get']>>;

function viewFromCampaign(campaign: Campaign | undefined): Partial<ShellViewState> {
  if (!campaign) {
    return {};
  }

  return {
    activeCampaign: { id: campaign.id, name: campaign.name },
    systemModule: {
      id: campaign.systemModuleId,
      version: campaign.systemModuleVersion
    },
    playMode: campaign.playMode
  };
}

function buildOnboardingView(
  campaigns: CampaignRepository,
  current: CreateCampaignState,
  phase: Phase
): ShellViewState {
  const base: ShellViewState = {
    phase,
    activeCampaign: undefined,
    activeSession: undefined,
    systemModule: undefined,
    playMode: undefined,
    onboardingStep: current.step
  };

  if (current.step === 'system') {
    return base;
  }

  if (current.step === 'name' || current.step === 'play_mode') {
    return {
      ...base,
      systemModule: {
        id: current.systemId,
        version: current.systemVersion
      }
    };
  }

  const campaign = campaigns.get(current.campaignId);

  if (campaign) {
    return {
      ...base,
      ...viewFromCampaign(campaign),
      playMode: current.playMode
    };
  }

  return {
    ...base,
    activeCampaign: {
      id: current.campaignId,
      name: current.campaignName
    },
    playMode: current.playMode
  };
}

/** Projects the shell state into what the TUI header and suggestions need. */
export function buildShellViewState({ campaigns, sessions, state }: ViewStateDeps): ShellViewState {
  const { onboarding } = state;
  const phase: Phase = onboarding
    ? (`campaign_create:${onboarding.step}` as Phase)
    : state.attachedSession === null
      ? 'idle'
      : 'session';

  if (onboarding) {
    return buildOnboardingView(campaigns, onboarding, phase);
  }

  const campaign = state.activeCampaignId
    ? (campaigns.get(state.activeCampaignId) ?? undefined)
    : undefined;
  const session =
    state.activeCampaignId && state.activeSessionId
      ? sessions
          .listByCampaign(state.activeCampaignId)
          .find((entry) => entry.id === state.activeSessionId)
      : undefined;

  return {
    phase,
    activeCampaign: undefined,
    activeSession: session ? { id: session.id, title: session.title } : undefined,
    systemModule: undefined,
    playMode: undefined,
    onboardingStep: undefined,
    ...viewFromCampaign(campaign)
  };
}

/** The slash-command suggestions for the shell's current phase. */
export function listAvailableCommands(deps: ViewStateDeps): CommandSuggestion[] {
  return COMMAND_CATALOG[buildShellViewState(deps).phase];
}
