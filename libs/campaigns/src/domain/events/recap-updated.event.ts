/** A session's recap took in another exchange between the player and the GM. */
export class RecapUpdatedEvent {
  constructor(
    readonly sessionId: string,
    readonly recap: string
  ) {}
}
