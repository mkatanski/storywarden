/** `amount` of the unit `unit` passed in the session. Recorded as `time_advanced`. */
export class TimeAdvancedEvent {
  constructor(
    readonly sessionId: string,
    readonly unit: string,
    readonly amount: number
  ) {}
}
