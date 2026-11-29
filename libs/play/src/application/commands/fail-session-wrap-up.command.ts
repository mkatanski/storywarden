import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Fail the session's begun wrap-up with the reason the GM could not narrate it: log the failure,
 * end the step and end the session all the same, because a wrap-up ends its session whether or not
 * it succeeded. A session that did not begin a wrap-up, or has a begun turn, refuses it.
 */
export class FailSessionWrapUpCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly reason: string
  ) {
    super();
  }
}
