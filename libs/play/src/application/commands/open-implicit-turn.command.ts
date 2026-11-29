import { Command } from '@nestjs/cqrs';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';

/**
 * Make sure the live session has a turn in progress for a call of the tool `tool`: the turn in
 * progress, or, when none is, an implicit turn opened for the call, so every event the call appends
 * carries a turn.
 */
export class EnsureTurnCommand extends Command<TurnMetadata> {
  constructor(
    readonly session: SessionContext,
    readonly tool: string
  ) {
    super();
  }
}
