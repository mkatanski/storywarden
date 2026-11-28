import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Delete the pending influences of the session's turn `turnId`, which failed before its response.
 */
export class DiscardNarrativeInfluencesCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly turnId: string
  ) {
    super();
  }
}
