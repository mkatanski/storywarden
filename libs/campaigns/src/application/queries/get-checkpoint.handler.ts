import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { CheckpointRepository } from '../ports/checkpoint.repository';
import { GetCheckpointQuery } from './get-checkpoint.query';

/** Reads the checkpoint's snapshot. */
@QueryHandler(GetCheckpointQuery)
export class GetCheckpointHandler implements IQueryHandler<GetCheckpointQuery> {
  constructor(private readonly checkpoints: CheckpointRepository) {}

  execute({ checkpointId }: GetCheckpointQuery): Promise<unknown> {
    return promiseTry(() => this.checkpoints.load(checkpointId));
  }
}
