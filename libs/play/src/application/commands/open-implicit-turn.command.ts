import { Command } from '@nestjs/cqrs';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';

/**
 * Open an implicit turn in the live session for a call of the tool `tool`, one that writes, so
 * every event the call appends carries a turn. A turn in progress refuses it. It runs inside the turn change that runs
 * the call (`TurnChanges.runToolCall`), which reads that no turn is in progress and keeps any
 * other change out until the call settled.
 */
export class OpenImplicitTurnCommand extends Command<TurnMetadata> {
  constructor(
    readonly session: SessionContext,
    readonly tool: string
  ) {
    super();
  }
}
