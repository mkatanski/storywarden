import { Command } from '@nestjs/cqrs';
import type { OwnerAuditEntry } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Finalize the pending influences of the session's turns that already have a GM response event,
 * which a crash left pending, and delete them.
 */
export class DrainNarrativeInfluencesCommand extends Command<OwnerAuditEntry[]> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
