/**
 * The encounter `encounterId`'s counter `counterKey` moved on by `amount`. Recorded as
 * `round_advanced`.
 */
export class RoundAdvancedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly counterKey: string,
    readonly amount: number
  ) {}
}
