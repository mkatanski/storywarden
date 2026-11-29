import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmBrief } from '../live-session/gm/gm-brief';

/** A wrap-up begun, with the brief its GM narrates from, or none for a session already closed. */
export type BegunSessionWrapUp = { kind: 'already_ended' } | { kind: 'begun'; brief: GmBrief };

/**
 * Begin the wrap-up of the live session's session: return its GM brief, log that it started and
 * keep it as the session's begun step, which its record or failure ends. A closed session ends
 * once: for it, nothing is written. A begun turn or another begun step refuses it; an implicit turn
 * in progress ends first.
 */
export class BeginSessionWrapUpCommand extends Command<BegunSessionWrapUp> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
