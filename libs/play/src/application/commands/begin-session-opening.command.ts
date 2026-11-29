import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmBrief } from '../live-session/gm/gm-brief';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Begin the opening of the live session's session, or for a session resumed while open, the
 * briefing before the player's next move: return its GM brief, log that it started and keep it as
 * the session's begun step, which its record or failure ends. A begun turn or another begun step
 * refuses it; an implicit turn in progress ends first.
 */
export class BeginSessionOpeningCommand extends Command<GmBrief> {
  constructor(
    readonly session: SessionContext,
    readonly openingKind: OpeningKind
  ) {
    super();
  }
}
