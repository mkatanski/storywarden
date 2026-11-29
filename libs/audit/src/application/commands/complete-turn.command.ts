import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CompleteTurnInput } from '../ports/turn.repository';

/**
 * Complete the session's turn in progress with its player input and GM response events, or, for an
 * implicit turn, with neither.
 */
export class CompleteTurnCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly request: CompleteTurnInput
  ) {
    super();
  }
}
