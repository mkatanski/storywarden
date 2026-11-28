import type { SessionRepository } from '@storywarden/campaigns';
import type { Narration } from '../api/views.types';
import type { LiveSession } from '../live-session/live-session.types';
import type { CampaignRecord, StorywardenContext } from './storywarden.types';

/** What opening a session uses of the facade: the live sessions and the session rows. */
export type SessionOpeningDeps = Pick<
  StorywardenContext,
  'env' | 'options' | 'sessions' | 'liveSessions'
>;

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
 * and scene carried over. Then opens a live session on it, in the facade's application context,
 * and runs the opening narration: `resume` for a reused session, `new_session` otherwise. A session
 * row created here is closed again when setting up the live session or its opening fails, and the
 * error is rethrown; the failed session holds no connection of its own.
 */
export async function openCampaignSession(
  deps: SessionOpeningDeps,
  campaign: CampaignRecord
): Promise<OpenedLiveSession> {
  const { env, options, sessions } = deps;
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

    const session = deps.liveSessions.open(env, {
      systemsRoot: options.systemsRoot,
      mcpServerEntry: options.mcpServerEntry,
      campaignId: campaign.id,
      campaignName: campaign.name,
      playMode: campaign.playMode,
      sessionId,
      sessionTitle,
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
