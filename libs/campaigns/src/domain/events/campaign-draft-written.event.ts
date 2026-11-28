/**
 * A generated campaign draft was written to its file, and promoted to the canon of a campaign when
 * the command named one.
 */
export class CampaignDraftWrittenEvent {
  constructor(
    readonly slug: string,
    readonly file: string,
    readonly promotion: { readonly campaignId: string; readonly canonEntryId: string } | null
  ) {}
}
