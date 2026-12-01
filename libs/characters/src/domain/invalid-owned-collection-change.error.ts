import type { PackScopedRef } from '@storywarden/shared/domain';
import type { ItemLocationData } from './value-objects/item-location';

/**
 * An owned collection refuses a change: a grant of no items, a power the owner was not granted, or
 * a move or preparation the pinned module's rules forbid.
 */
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

  /** The module's rules refuse the item at `to`, for `reason`. */
  static placementRefused(
    itemRef: PackScopedRef,
    to: ItemLocationData,
    reason: string
  ): InvalidOwnedCollectionChangeError {
    const place = to.assignmentKey ? `${to.location} (${to.assignmentKey})` : to.location;

    return new InvalidOwnedCollectionChangeError(
      `Cannot move ${itemRef.kind}:${itemRef.id} to ${place}: ${reason}`
    );
  }

  /** The module's rules refuse to prepare the power, for `reason`. */
  static preparationRefused(
    powerRef: PackScopedRef,
    reason: string
  ): InvalidOwnedCollectionChangeError {
    return new InvalidOwnedCollectionChangeError(
      `Cannot prepare ${powerRef.kind}:${powerRef.id}: ${reason}`
    );
  }

  /** Only characters own items and prepared powers. */
  static notACharacter(): InvalidOwnedCollectionChangeError {
    return new InvalidOwnedCollectionChangeError(
      'Owned runtime collections only support character owners'
    );
  }
}
