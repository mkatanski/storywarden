/** An open session was closed; a session ends once. */
export class SessionEndedEvent {
  constructor(
    readonly sessionId: string,
    readonly campaignId: string
  ) {}
}
