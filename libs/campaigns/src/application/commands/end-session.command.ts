import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/** End the session: close it if it is open. Ending a closed or missing session does nothing. */
export class EndSessionCommand extends Command<void> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
