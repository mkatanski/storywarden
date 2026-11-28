/** No campaign has the id a command or query names. */
export class CampaignNotFoundError extends Error {
  override readonly name = 'CampaignNotFoundError';

  constructor(readonly campaignId: string) {
    super(`Missing campaign: ${campaignId}`);
  }
}
