import type { ContestResolutionResult } from '../check.types';

/** A contest was resolved in the session `sessionId`, with `result`. */
export class ContestResolvedEvent {
  constructor(
    readonly sessionId: string,
    readonly result: ContestResolutionResult
  ) {}
}
