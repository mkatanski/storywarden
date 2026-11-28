import type { RecordedNarrativeInfluence } from '../narrative-influence.types';

/**
 * The GM recorded how narrative state influenced a turn of the session `sessionId`: `influence`
 * is the explanation, or the pending influence (with null event ids) that the turn finalizes.
 */
export class NarrativeInfluenceRecordedEvent {
  constructor(
    readonly sessionId: string,
    readonly influence: RecordedNarrativeInfluence
  ) {}
}
