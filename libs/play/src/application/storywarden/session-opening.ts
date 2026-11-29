import { StartSessionCommand } from '@storywarden/campaigns';
import type { Narration } from '../api/views.types';
import type { LiveSession } from '../live-session/live-session.types';
import { campaignContextOf } from '../play-contexts';
import { GetOpeningKindQuery } from '../queries/get-opening-kind.query';
import type { CampaignRecord, StorywardenContext } from './storywarden.types';

/** What opening a session uses of the facade: its options, the live sessions and the buses. */
export type SessionOpeningDeps = Pick<
  StorywardenContext,
  'options' | 'commandBus' | 'queryBus' | 'liveSessions'
>;

/** A live session on a campaign's session, and the narration that opened it. */
export type OpenedCampaignSession = { session: LiveSession; opening: Narration };

/**
 * Reuses the campaign's open session, or starts `Session N+1` with the previous session's recap
 * and scene carried over (campaigns' `StartSessionCommand`). Then opens a live session on it, in the
 * facade's application context (`OpenLiveSessionCommand`), and narrates the opening
 * (`NarrateOpeningCommand`): `resume` for a reused session whose opening completed before,
 * `new_session` otherwise (`GetOpeningKindQuery`). When opening the live session or its narration
 * fails, the error reaches the caller and the session stays open, so the next attempt picks the
 * same session up and opens it as new rather than leaving an unplayed session behind; the failed
 * live session holds no connection of its own.
 */
export async function openCampaignSession(
  deps: SessionOpeningDeps,
  campaign: CampaignRecord
): Promise<OpenedCampaignSession> {
  const { options, commandBus, queryBus } = deps;
  const campaignContext = campaignContextOf(campaign);
  const { sessionId, title, resumed } = await commandBus.execute(
    new StartSessionCommand(campaignContext)
  );
  // A session started just now has never been opened.
  const openingKind = resumed
    ? await queryBus.execute(new GetOpeningKindQuery({ ...campaignContext, sessionId }))
    : 'new_session';
  const session = await deps.liveSessions.open({
    campaignId: campaign.id,
    campaignName: campaign.name,
    playMode: campaign.playMode,
    sessionId,
    sessionTitle: title,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });

  return { session, opening: await session.runOpening(openingKind) };
}
