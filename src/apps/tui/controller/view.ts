import type { CampaignInfo, PlayMode } from '#use-cases/index.js';
import type { Phase, TuiState } from './state.js';

export type HeaderView = {
  phase: Phase;
  activeCampaign: { id: string; name: string } | undefined;
  activeSession: { id: string; title: string } | undefined;
  systemModule: { id: string; version: string } | undefined;
  playMode: PlayMode | undefined;
  onboardingStep: string | undefined;
};

const EMPTY_HEADER: Omit<HeaderView, 'phase'> = {
  activeCampaign: undefined,
  activeSession: undefined,
  systemModule: undefined,
  playMode: undefined,
  onboardingStep: undefined
};

export function phaseOf(state: TuiState): Phase {
  switch (state.kind) {
    case 'idle':
      return 'idle';
    case 'dialog':
      return `campaign_create:${state.step}`;
    case 'onboarding':
      return 'campaign_create:character';
    case 'session':
      return 'session';
  }
}

function campaignHeader(
  campaign: CampaignInfo
): Pick<HeaderView, 'activeCampaign' | 'systemModule' | 'playMode'> {
  return {
    activeCampaign: { id: campaign.id, name: campaign.name },
    systemModule: { id: campaign.systemModuleId, version: campaign.systemModuleVersion },
    playMode: campaign.playMode
  };
}

/** Projects the controller state into what the TUI header shows. */
export function buildHeaderView(state: TuiState): HeaderView {
  const phase = phaseOf(state);

  switch (state.kind) {
    case 'idle':
      return { ...EMPTY_HEADER, phase };
    case 'dialog':
      return {
        ...EMPTY_HEADER,
        phase,
        onboardingStep: state.step,
        systemModule:
          state.step === 'system'
            ? undefined
            : { id: state.system.id, version: state.system.version }
      };
    case 'onboarding':
      return {
        ...EMPTY_HEADER,
        ...campaignHeader(state.onboarding.campaign),
        phase,
        onboardingStep: 'character'
      };
    case 'session':
      return {
        ...EMPTY_HEADER,
        ...campaignHeader(state.session.campaign),
        phase,
        activeSession: { id: state.session.session.id, title: state.session.session.title }
      };
  }
}
