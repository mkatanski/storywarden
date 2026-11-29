import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SessionEndResult } from '../api/views.types';

/** A session wrapped up: the GM's narration of the wrap-up. */
export type SessionWrappedUp = Extract<SessionEndResult, { kind: 'wrapped_up' }>;

/**
 * Record the GM's narration of the session's begun wrap-up and end the session. A session that did
 * not begin a wrap-up, has a begun turn, or has ended since, refuses it; an implicit turn that the
 * GM's tool calls opened during the wrap-up ends first.
 */
export class RecordSessionWrapUpCommand extends Command<SessionWrappedUp> {
  constructor(
    readonly session: SessionContext,
    readonly narration: string
  ) {
    super();
  }
}
