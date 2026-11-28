/** A campaign's policy got a new draft version, which is not active until it is activated. */
export class PolicyVersionDraftedEvent {
  constructor(
    readonly campaignId: string,
    readonly version: number
  ) {}
}
