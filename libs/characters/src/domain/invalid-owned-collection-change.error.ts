import type { PackScopedRef } from '@storywarden/shared/domain';

/** An owned collection refuses a change: a grant of no items, or a power the owner was not granted. */
export class InvalidOwnedCollectionChangeError extends Error {
  override readonly name = 'InvalidOwnedCollectionChangeError';

  private constructor(message: string) {
    super(message);
  }

  /** An item is granted in a positive whole number. */
  static quantity(): InvalidOwnedCollectionChangeError {
    return new InvalidOwnedCollectionChangeError('Owned item quantity must be a positive integer');
  }

  /** Only a granted power can be prepared. */
  static powerNotGranted(powerRef: PackScopedRef): InvalidOwnedCollectionChangeError {
    return new InvalidOwnedCollectionChangeError(
      `Power is not granted: ${powerRef.kind}:${powerRef.id}`
    );
  }

  /** Only characters own items and prepared powers. */
  static notACharacter(): InvalidOwnedCollectionChangeError {
    return new InvalidOwnedCollectionChangeError(
      'Owned runtime collections only support character owners'
    );
  }
}
