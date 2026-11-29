import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Have the live session's internal GM narrate the opening of its session, or for a session resumed
 * while open, the briefing before the player's next move. An opening is no turn.
 */
export class NarrateOpeningCommand extends Command<Narration> {
  constructor(
    readonly session: SessionContext,
    readonly openingKind: OpeningKind
  ) {
    super();
  }
}
