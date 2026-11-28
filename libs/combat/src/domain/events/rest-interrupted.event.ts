/**
 * The rest in progress, `restStateId` of the kind `restKindId`, ended without recoveries.
 * Recorded as `rest_interrupted`.
 */
export class RestInterruptedEvent {
  constructor(
    readonly sessionId: string,
    readonly restStateId: string,
    readonly restKindId: string
  ) {}
}
