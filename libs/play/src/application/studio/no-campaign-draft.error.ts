/**
 * A model's campaign draft that cannot be used, whatever is wrong with it: the reply is not JSON,
 * it is not a draft, or a field is blank. The owner reads the same message for each; `cause`
 * keeps the details.
 */
export class NoCampaignDraftError extends Error {
  override readonly name = 'NoCampaignDraftError';

  constructor(options?: ErrorOptions) {
    super('Campaign studio did not return a draft', options);
  }
}
