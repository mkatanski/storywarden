import type { CheckResolutionResult } from '../check.types';

/** A check was resolved in the session `sessionId`, with `result`. */
export class CheckResolvedEvent {
  constructor(
    readonly sessionId: string,
    readonly result: CheckResolutionResult
  ) {}
}
