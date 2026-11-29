import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Fail the live session's turn in progress, begun or implicit: mark it failed and discard its
 * pending narrative influences. With `turnId`, only that turn: another turn in progress, or none,
 * refuses it, so a caller that cleans up the turn it began never fails a later one.
 */
export class FailGmTurnCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly turnId?: string
  ) {
    super();
  }
}
