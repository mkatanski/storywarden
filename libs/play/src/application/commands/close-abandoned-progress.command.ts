import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Close what earlier processes left in progress in the session, once per application context:
 * its turns still in progress, which are abandoned and lose the influences they left pending, and
 * a step of its opening or wrap-up that the log leaves begun. `OpenLiveSessionCommand` dispatches
 * it; a later open of the session in the same context closes nothing, so it never ends what a live
 * session of this context has in progress.
 */
export class CloseAbandonedProgressCommand extends Command<void> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
