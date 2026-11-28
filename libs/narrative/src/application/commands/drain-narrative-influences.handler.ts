import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { OwnerAuditEntry } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeInfluenceService } from '../narrative-influence.service';
import { DrainNarrativeInfluencesCommand } from './drain-narrative-influences.command';

/** Persists and deletes the session's finalizable pending influences in one transaction. */
@CommandHandler(DrainNarrativeInfluencesCommand)
export class DrainNarrativeInfluencesHandler implements ICommandHandler<DrainNarrativeInfluencesCommand> {
  constructor(private readonly influences: NarrativeInfluenceService) {}

  execute({ session }: DrainNarrativeInfluencesCommand): Promise<OwnerAuditEntry[]> {
    return promiseTry(() => this.influences.drainPending(session));
  }
}
