import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/** What the player said in a turn and what the GM answered. */
export type RecapExchange = { playerInput: string; gmResponse: string };

/** Add a turn's exchange to the session's recap. */
export class UpdateRecapCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly exchange: RecapExchange
  ) {
    super();
  }
}
