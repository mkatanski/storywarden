import { Command } from '@nestjs/cqrs';
import type { OwnerAuditEntry } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';
import type { FinalizePendingNarrativeInfluencesInput } from '../narrative-influence.service';

/**
 * Finalize the pending influences of the session's turn `input.turnId` against its GM response
 * event: record each one as an owner-audit explanation, and delete them.
 */
export class FinalizeNarrativeInfluencesCommand extends Command<OwnerAuditEntry[]> {
  constructor(
    readonly session: SessionContext,
    readonly input: FinalizePendingNarrativeInfluencesInput
  ) {
    super();
  }
}
