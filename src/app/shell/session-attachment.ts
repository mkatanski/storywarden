import { createLiveSession } from '../bootstrap.js';
import { createSystemRuntimeSupport } from '#composition/system-runtime-support.js';
import { getInstalledSystem } from './installed-systems.js';
import type { CampaignRepository, ShellContext } from './types.js';
import type { PlayMode } from '#domains/campaign/types.js';
import type { SessionRepository } from '#domains/campaign/sessions/session-repository.js';

export type AttachSessionInput = {
  campaignId: string;
  campaignName: string;
  playMode: PlayMode;
  preferredOpeningKind: 'new_session' | 'resume';
};

export function servicesForCampaign(campaigns: CampaignRepository, campaignId: string) {
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  return {
    campaign,
    runtimeSupport: createSystemRuntimeSupport(
      getInstalledSystem(campaign.systemModuleId, campaign.systemModuleVersion)
    )
  };
}

function buildNextSessionTitle(sessions: SessionRepository, campaignId: string) {
  return `Session ${sessions.listByCampaign(campaignId).length + 1}`;
}

/**
 * Reuses the campaign's open session or opens the next one (carrying over the previous recap and
 * scene), attaches a live session to the shell and runs its opening narration.
 */
export async function attachToCampaignSession(context: ShellContext, input: AttachSessionInput) {
  const { env, options, dataDir, campaigns, sessions, state } = context;
  const openSession = sessions.getLatestOpenByCampaign(input.campaignId);
  const previousSession = openSession
    ? null
    : (sessions.listByCampaign(input.campaignId)[0] ?? null);
  const sessionTitle = openSession?.title ?? buildNextSessionTitle(sessions, input.campaignId);
  const sessionId =
    openSession?.id ??
    sessions.create({
      campaignId: input.campaignId,
      title: sessionTitle
    });
  const openingKind = openSession ? 'resume' : input.preferredOpeningKind;
  const runtimeSupport = servicesForCampaign(campaigns, input.campaignId).runtimeSupport;

  if (!openSession && previousSession) {
    if (previousSession.recap) {
      sessions.updateRecap(sessionId, previousSession.recap);
    }

    const previousScene = sessions.getSceneState(previousSession.id);

    if (previousScene) {
      sessions.setSceneState(sessionId, previousScene);
    }
  }

  const attachedSession = createLiveSession(env, {
    campaignId: input.campaignId,
    campaignName: input.campaignName,
    playMode: input.playMode,
    dataDir,
    sessionId,
    sessionTitle,
    runNarration: options.runNarration,
    runLifecycleNarration: options.runLifecycleNarration,
    advancementDerivedStateLookup:
      options.advancementDerivedStateLookup ?? runtimeSupport.advancementDerivedStateLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion,
    generateDraft: options.generateDraft
  });
  state.onboarding = null;

  try {
    const opening = await attachedSession.runSessionOpening(openingKind);

    state.activeCampaignId = input.campaignId;
    state.activeSessionId = sessionId;
    state.attachedSession = attachedSession;

    return opening;
  } catch (error) {
    if (!openSession) {
      sessions.close(sessionId);
    }
    state.activeCampaignId = input.campaignId;
    state.activeSessionId = null;
    state.attachedSession = null;
    throw error;
  }
}
