import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Narrate the opening of the live session's session, or for a session resumed while open, the
 * briefing before the player's next move. An opening is no turn.
 */
export class NarrateOpeningCommand extends Command<Narration> {
  constructor(
    readonly session: SessionContext,
    readonly openingKind: OpeningKind
  ) {
    super();
  }
}
