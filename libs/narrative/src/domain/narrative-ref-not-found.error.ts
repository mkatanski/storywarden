/**
 * A typed ref does not point at anything in the campaign: not the campaign itself, none of its
 * characters, and none of its active NPC or location refs.
 */
export class NarrativeRefNotFoundError extends Error {
  override readonly name = 'NarrativeRefNotFoundError';

  constructor(refKind: string, refId: string) {
    super(`Narrative ref not found: ${refKind}:${refId}`);
  }
}
