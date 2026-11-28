import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { TurnRepository } from '../ports/turn.repository';
import { RecordGmResponseCommand } from './record-gm-response.command';

/**
 * Records the response event. The repository checks that the turn is in progress and that the
 * event belongs to it, and writes, in one transaction of its own.
 */
@CommandHandler(RecordGmResponseCommand)
export class RecordGmResponseHandler implements ICommandHandler<RecordGmResponseCommand> {
  constructor(private readonly turns: TurnRepository) {}

  // The turn id alone names the turn; the command carries the session as every command does.
  execute({ request }: RecordGmResponseCommand): Promise<void> {
    return promiseTry(() => {
      this.turns.recordGmResponseEventId(request);
    });
  }
}
