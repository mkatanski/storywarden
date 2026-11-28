/** A session id names a session that belongs to another campaign than the one that asks. */
export class SessionOfAnotherCampaignError extends Error {
  override readonly name = 'SessionOfAnotherCampaignError';

  constructor(
    readonly sessionId: string,
    readonly campaignId: string
  ) {
    super(`Session ${sessionId} already belongs to campaign ${campaignId}`);
  }
}
