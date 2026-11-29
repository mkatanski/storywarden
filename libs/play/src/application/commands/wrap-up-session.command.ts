import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SessionEndResult } from '../api/views.types';

/**
 * End the live session's session: its internal GM narrates the wrap-up, and the session closes
 * whether or not the wrap-up succeeded. A session that is closed already ends once: nothing is
 * narrated or written.
 */
export class WrapUpSessionCommand extends Command<SessionEndResult> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
