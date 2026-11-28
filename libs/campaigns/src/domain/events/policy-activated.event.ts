/**
 * One of a campaign's policy versions became the active one, superseding the version active before,
 * and the campaign took the locale of its policy.
 */
export class PolicyActivatedEvent {
  constructor(
    readonly campaignId: string,
    readonly version: number,
    readonly locale: string
  ) {}
}
