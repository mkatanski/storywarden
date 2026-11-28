import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { OwnerAuditEntry } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeInfluenceService } from '../narrative-influence.service';
import { FinalizeNarrativeInfluencesCommand } from './finalize-narrative-influences.command';

/**
 * Persists the turn's pending influences and deletes them in one transaction, through the influence
 * service; an influence recorded under another policy version fails the command with nothing
 * written.
 */
@CommandHandler(FinalizeNarrativeInfluencesCommand)
export class FinalizeNarrativeInfluencesHandler implements ICommandHandler<FinalizeNarrativeInfluencesCommand> {
  constructor(private readonly influences: NarrativeInfluenceService) {}

  execute({ session, input }: FinalizeNarrativeInfluencesCommand): Promise<OwnerAuditEntry[]> {
    return promiseTry(() => this.influences.finalizePending(session, input));
  }
}
