/**
 * A generated campaign draft cannot be written: its slug is not a safe folder name, or a draft
 * with that slug exists. The messages are the texts the player reads.
 */
export class InvalidCampaignDraftError extends Error {
  override readonly name = 'InvalidCampaignDraftError';

  private constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }

  /** The slug must be one path segment of letters, digits and hyphens. */
  static unsafeSlug(): InvalidCampaignDraftError {
    return new InvalidCampaignDraftError(
      'Generated campaign slug must be a single safe path segment'
    );
  }

  /** A draft never overwrites another one with the same slug. */
  static slugTaken(slug: string, cause: unknown): InvalidCampaignDraftError {
    return new InvalidCampaignDraftError(`Campaign draft already exists for slug: ${slug}`, {
      cause
    });
  }
}
