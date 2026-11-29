import { Command } from '@nestjs/cqrs';
import type { CampaignRecord } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import type { LiveSessionOptions } from '../live-session/live-session.types';

/**
 * Who narrates a live session: its internal GM, an agent on the application context's runtime, or
 * an external GM, such as an MCP client's model, which drives the turn, opening and wrap-up
 * commands itself.
 */
export type LiveSessionGm = 'internal' | 'external';

/**
 * The campaign and session a live session plays, and who narrates it, by default the internal GM.
 * Without ids it plays the default campaign's default session; a campaign that does not exist yet
 * is created with the name and play mode, and a session that does not exist yet with the title.
 */
export type OpenLiveSessionRequest = Pick<
  LiveSessionOptions,
  'campaignId' | 'campaignName' | 'playMode' | 'sessionId' | 'sessionTitle'
> & { gm?: LiveSessionGm };

/** A live session that is ready to take input. */
export type OpenedLiveSession = {
  /** The campaign, as stored when the session opened. */
  campaign: CampaignRecord;
  /**
   * The session the live session plays, whose turn is its turn in progress. Every command of the
   * live session takes this value, which keys its GM and its turn.
   */
  session: SessionContext;
  /** The session's title, as stored. */
  title: string;
};

/**
 * Open a live session in the application context's data directory: make sure its campaign and
 * session exist, close the turns and the step of its opening or wrap-up that earlier processes left
 * in progress, recover the influences a crash left pending, run the startup step and open its
 * internal GM, or, for an external GM, keep its turn in progress without one. Only the first open
 * of a session in the application context closes anything, so opening it again never ends what a
 * live session of this context has in progress.
 */
export class OpenLiveSessionCommand extends Command<OpenedLiveSession> {
  constructor(readonly request: OpenLiveSessionRequest) {
    super();
  }
}
