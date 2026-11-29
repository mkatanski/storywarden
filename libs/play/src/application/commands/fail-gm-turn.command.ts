import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Fail the live session's turn in progress, begun or implicit: mark it failed and discard its
 * pending narrative influences.
 */
export class FailGmTurnCommand extends Command<void> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
