/** A campaign has no policy version with the number its activation names. */
export class PolicyVersionNotFoundError extends Error {
  override readonly name = 'PolicyVersionNotFoundError';

  constructor(
    readonly campaignId: string,
    readonly version: number
  ) {
    super(`Cannot activate missing policy version ${version} for campaign ${campaignId}`);
  }
}
