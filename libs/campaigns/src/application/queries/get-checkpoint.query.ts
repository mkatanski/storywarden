import { Query } from '@nestjs/cqrs';

/**
 * The snapshot saved as checkpoint `checkpointId`, as it was saved, or null when there is none.
 * Checkpoints are stored by id alone, so the query names no session.
 */
export class GetCheckpointQuery extends Query<unknown> {
  constructor(readonly checkpointId: string) {
    super();
  }
}
