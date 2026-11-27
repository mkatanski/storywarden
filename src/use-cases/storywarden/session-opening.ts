import type { EnvInput } from '#infra/config/env.js';
import type { AdvancementDerivedStateProviderRegistry } from '#domains/actors/index.js';
import type { SessionRepository } from '#domains/campaign/index.js';
import type { Narration } from '../api/views.js';
import { openLiveSession, type LiveSession } from '../bootstrap.js';
import type { AppScope } from '../scopes/index.js';
import { loadInstalledSystem, resolveAdvancementLookup } from './systems.js';
import type { CampaignRecord, StorywardenOptions } from './types.js';

export type SessionOpeningDeps = {
  env: EnvInput;
  options: StorywardenOptions;
  /** The facade's app scope, which the live session shares. */
  appScope: AppScope;
  advancementProviders: AdvancementDerivedStateProviderRegistry;
};

export type OpenedLiveSession = { session: LiveSession; opening: Narration };

/** Gives a new session the recap and the scene the previous session ended with. */
function carryOverPreviousSession(
  sessions: SessionRepository,
  previousSession: { id: string; recap: string },
  sessionId: string
) {
  if (previousSession.recap) {
    sessions.updateRecap(sessionId, previousSession.recap);
  }

  const previousScene = sessions.getSceneState(previousSession.id);

  if (previousScene) {
    sessions.setSceneState(sessionId, previousScene);
  }
}

/**
 * Reuses the campaign's open session, or creates `Session N+1` with the previous session's recap
 * and scene carried over. Then opens a live session on it, on the facade's app scope, and runs the
 * opening narration: `resume` for a reused session, `new_session` otherwise. A session row created
 * here is closed again when setting up the live session or its opening fails, and the error is
 * rethrown; the failed session holds no connection of its own.
 */
export async function openCampaignSession(
  deps: SessionOpeningDeps,
  campaign: CampaignRecord
): Promise<OpenedLiveSession> {
  const { env, options, appScope, advancementProviders } = deps;
  const { sessions } = appScope.campaign;
  const openSession = sessions.getLatestOpenByCampaign(campaign.id);
  const previousSessions = openSession ? [] : sessions.listByCampaign(campaign.id);
  const sessionTitle = openSession?.title ?? `Session ${previousSessions.length + 1}`;
  const sessionId =
    openSession?.id ?? sessions.create({ campaignId: campaign.id, title: sessionTitle });

  try {
    const previousSession = previousSessions.at(0);

    if (previousSession) {
      carryOverPreviousSession(sessions, previousSession, sessionId);
    }

    const session = openLiveSession(appScope, env, {
      systemsRoot: options.systemsRoot,
      mcpServerEntry: options.mcpServerEntry,
      campaignId: campaign.id,
      campaignName: campaign.name,
      playMode: campaign.playMode,
      sessionId,
      sessionTitle,
      agentRuntime: options.agentRuntime,
      advancementProviders,
      advancementDerivedStateLookup: resolveAdvancementLookup(
        options.advancementDerivedStateLookup,
        () => loadInstalledSystem(options.systemsRoot, campaign, advancementProviders),
        advancementProviders
      ),
      generateCharacterSuggestion: options.generateCharacterSuggestion
    });
    const opening = await session.runOpening(openSession ? 'resume' : 'new_session');

    return { session, opening };
  } catch (error) {
    if (!openSession) {
      sessions.close(sessionId);
    }

    throw error;
  }
}
