import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';

/**
 * Complete the live session's begun turn with the GM's narration: log and record it, finalize the
 * turn's pending narrative influences, add the exchange to the recap and complete the turn. A
 * completion that fails marks the turn failed.
 */
export class CompleteGmTurnCommand extends Command<Narration> {
  constructor(
    readonly session: SessionContext,
    readonly narration: string
  ) {
    super();
  }
}
