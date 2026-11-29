import { Command } from '@nestjs/cqrs';
import type { CampaignRecord } from '@storywarden/campaigns';
import type { NoPlayableCharacter, UseCaseResult } from '../api/results.types';
import type { OpenedLiveSession } from './open-live-session.command';

/** A live session an external GM drives, and whether its session was open before. */
export type OpenedExternalGmSession = OpenedLiveSession & {
  /** True when the campaign's open session was picked up, false for a session started now. */
  resumed: boolean;
};

/**
 * Open the campaign's session as a live session an external GM drives, such as an MCP client's
 * model: its open session, or its next one. A campaign without a playable character opens none, as
 * the TUI's onboarding starts no session before the first one.
 */
export class OpenExternalGmSessionCommand extends Command<
  UseCaseResult<OpenedExternalGmSession, NoPlayableCharacter>
> {
  constructor(readonly campaign: CampaignRecord) {
    super();
  }
}
