import type { SaveResolutionResult } from '../check.types';

/** A save was resolved in the session `sessionId`, with `result`. */
export class SaveResolvedEvent {
  constructor(
    readonly sessionId: string,
    readonly result: SaveResolutionResult
  ) {}
}
