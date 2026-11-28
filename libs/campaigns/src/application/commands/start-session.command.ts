import { Command } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';

/** The session a campaign plays next: its id and title, and whether it was open already. */
export type StartedSession = { sessionId: string; title: string; resumed: boolean };

/**
 * Pick up the campaign's open session, or start its next one, `Session N`, with the recap and the
 * scene of the session before it.
 */
export class StartSessionCommand extends Command<StartedSession> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
