import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';

/**
 * The event kind `RecordSessionOpeningHandler` logs when an opening completes; `GetOpeningKindQuery`
 * reads it to tell whether the session has been opened.
 */
export const SESSION_OPENING_COMPLETED = 'session_opening_completed';

/**
 * Record the GM's narration of the session's begun opening, which completes the opening with the
 * kind it was begun with. A session that did not begin an opening, or has a begun turn, refuses
 * it; an implicit turn that the GM's tool calls opened during the opening ends first.
 */
export class RecordSessionOpeningCommand extends Command<Narration> {
  constructor(
    readonly session: SessionContext,
    readonly narration: string
  ) {
    super();
  }
}
