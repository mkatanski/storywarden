import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { FailTurnInput } from '../ports/turn.repository';

/** Mark the session's turn in progress failed, with whichever of its events were recorded. */
export class FailTurnCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly request: FailTurnInput
  ) {
    super();
  }
}
