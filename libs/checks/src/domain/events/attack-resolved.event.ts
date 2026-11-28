import type { AttackResolutionResult } from '../check.types';

/** A attack was resolved in the session `sessionId`, with `result`. */
export class AttackResolvedEvent {
  constructor(
    readonly sessionId: string,
    readonly result: AttackResolutionResult
  ) {}
}
