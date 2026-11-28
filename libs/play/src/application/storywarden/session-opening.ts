import { EndSessionCommand, StartSessionCommand } from '@storywarden/campaigns';
import type { Narration } from '../api/views.types';
import type { LiveSession } from '../live-session/live-session.types';
import { campaignContextOf } from '../play-contexts';
import type { CampaignRecord, StorywardenContext } from './storywarden.types';

/** What opening a session uses of the facade: its options, the live sessions and the buses. */
export type SessionOpeningDeps = Pick<
  StorywardenContext,
  'options' | 'commandBus' | 'liveSessions'
>;

export type OpenedLiveSession = { session: LiveSession; opening: Narration };

/**
 * Reuses the campaign's open session, or starts `Session N+1` with the previous session's recap
 * and scene carried over. Then opens a live session on it, in the facade's application context,
 * and runs the opening narration: `resume` for a reused session, `new_session` otherwise. A session
 * started here is ended again when setting up the live session or its opening fails, and the error
 * is rethrown; the failed session holds no connection of its own.
 */
export async function openCampaignSession(
  deps: SessionOpeningDeps,
  campaign: CampaignRecord
): Promise<OpenedLiveSession> {
  const { options, commandBus } = deps;
  const campaignContext = campaignContextOf(campaign);
  const { sessionId, title, resumed } = await commandBus.execute(
    new StartSessionCommand(campaignContext)
  );

  try {
    const session = await deps.liveSessions.open({
      campaignId: campaign.id,
      campaignName: campaign.name,
      playMode: campaign.playMode,
      sessionId,
      sessionTitle: title,
      generateCharacterSuggestion: options.generateCharacterSuggestion
    });
    const opening = await session.runOpening(resumed ? 'resume' : 'new_session');

    return { session, opening };
  } catch (error) {
    if (!resumed) {
      await commandBus.execute(new EndSessionCommand({ ...campaignContext, sessionId }));
    }

    throw error;
  }
}
