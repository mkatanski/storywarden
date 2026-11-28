import type { ProgressionPayloadByKind } from '../progression-record.types';

/**
 * The rest in progress completed: `completion` names it, how long it lasted, whether it was
 * interrupted, its resting characters and the recoveries they get. Recorded as `rest_completed`,
 * with `completion` as its payload.
 */
export class RestCompletedEvent {
  constructor(
    readonly sessionId: string,
    readonly completion: ProgressionPayloadByKind['rest_completed']
  ) {}
}
