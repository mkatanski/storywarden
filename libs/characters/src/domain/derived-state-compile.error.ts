import { toErrorMessage } from '@storywarden/shared/util';

/** What a failed compile names: the character, and the provider that could not compile it. */
export type DerivedStateCompileFailure = {
  characterId: string;
  characterName: string;
  providerId: string;
  providerVersion: string;
};

/**
 * A character's advancement provider failed to compile its derived state, for example because the
 * sheet names a record the module's compendium lacks. The message names the character, so the
 * owner knows which sheet to fix, and the provider's error is the cause.
 */
export class DerivedStateCompileError extends Error {
  override readonly name = 'DerivedStateCompileError';

  constructor(
    readonly failure: DerivedStateCompileFailure,
    cause: unknown
  ) {
    super(
      `Character "${failure.characterName}" (${failure.characterId}) cannot be compiled by advancement provider ${failure.providerId}: ${toErrorMessage(cause)}`,
      { cause }
    );
  }

  /** The provider's own message, without the character. */
  get reason(): string {
    return toErrorMessage(this.cause);
  }
}
