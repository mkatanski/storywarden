import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Fail the session's begun opening with the reason the GM could not narrate it: log the failure
 * and end the step, so the opening can begin again. A session that did not begin an opening, or
 * has a begun turn, refuses it.
 */
export class FailSessionOpeningCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly reason: string
  ) {
    super();
  }
}
