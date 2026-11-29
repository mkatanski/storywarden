import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SessionEndResult } from '../api/views.types';
import type { GmBrief } from '../live-session/gm/gm-brief';

/**
 * A wrap-up begun, with the brief its GM narrates from; or none, because the session was closed
 * already, or because the brief could not be built and the session ended without a wrap-up.
 */
export type BegunSessionWrapUp =
  | Extract<SessionEndResult, { kind: 'already_ended' | 'wrap_up_failed' }>
  | { kind: 'begun'; brief: GmBrief };

/**
 * Begin the wrap-up of the live session's session: log that it started, return its GM brief and
 * keep it as the session's begun step, which its record or failure ends. A closed session ends
 * once: for it, nothing is written. A brief that cannot be built fails the wrap-up at once: the
 * failure is logged and the session ends all the same, with no step begun. A begun turn or another
 * begun step refuses it; an implicit turn in progress ends first.
 */
export class BeginSessionWrapUpCommand extends Command<BegunSessionWrapUp> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
