import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeInfluenceService } from '../narrative-influence.service';
import { DiscardNarrativeInfluencesCommand } from './discard-narrative-influences.command';

/** Deletes the turn's pending influences, one statement that needs no transaction. */
@CommandHandler(DiscardNarrativeInfluencesCommand)
export class DiscardNarrativeInfluencesHandler implements ICommandHandler<DiscardNarrativeInfluencesCommand> {
  constructor(private readonly influences: NarrativeInfluenceService) {}

  execute({ turnId }: DiscardNarrativeInfluencesCommand): Promise<void> {
    return promiseTry(() => {
      this.influences.discardPending(turnId);
    });
  }
}
