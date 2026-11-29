import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmBrief } from '../live-session/gm/gm-brief';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Begin the opening of the live session's session, or for a session resumed while open, the
 * briefing before the player's next move: log that it started and return its GM brief. The opening
 * runs outside any turn, so a begun turn in progress refuses it and an implicit one ends first.
 */
export class BeginSessionOpeningCommand extends Command<GmBrief> {
  constructor(
    readonly session: SessionContext,
    readonly openingKind: OpeningKind
  ) {
    super();
  }
}
