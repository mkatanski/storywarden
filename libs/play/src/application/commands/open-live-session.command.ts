import { Command } from '@nestjs/cqrs';
import type { CampaignRecord } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import type { LiveSessionOptions } from '../live-session/live-session.types';

/**
 * The campaign and session a live session plays. Without ids it plays the default campaign's
 * default session; a campaign that does not exist yet is created with the name and play mode, and
 * a session that does not exist yet with the title.
 */
export type OpenLiveSessionRequest = Pick<
  LiveSessionOptions,
  'campaignId' | 'campaignName' | 'playMode' | 'sessionId' | 'sessionTitle'
>;

/** A live session that is ready to take input. */
export type OpenedLiveSession = {
  /** The campaign, as stored when the session opened. */
  campaign: CampaignRecord;
  /**
   * The session the live session plays, whose turn is the GM turn in progress. Every command of
   * the live session takes this value, which keys its GM.
   */
  session: SessionContext;
  /** The session's title, as stored. */
  title: string;
};

/**
 * Open a live session in the application context's data directory: make sure its campaign and
 * session exist, recover the influences a crash left pending, run the startup step and open its
 * GM.
 */
export class OpenLiveSessionCommand extends Command<OpenedLiveSession> {
  constructor(readonly request: OpenLiveSessionRequest) {
    super();
  }
}
