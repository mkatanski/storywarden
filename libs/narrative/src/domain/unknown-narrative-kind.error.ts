/**
 * The campaign's pinned module defines narrative kinds, and a request names a relationship,
 * consequence or thread kind it does not define.
 */
export class UnknownNarrativeKindError extends Error {
  override readonly name = 'UnknownNarrativeKindError';

  constructor(category: 'relationship' | 'consequence' | 'thread', kind: string) {
    super(`Unknown ${category} kind: ${kind}`);
  }
}
