/** A campaign got a new open session. */
export class SessionStartedEvent {
  constructor(
    readonly sessionId: string,
    readonly campaignId: string,
    readonly title: string
  ) {}
}
