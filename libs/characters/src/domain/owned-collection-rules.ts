import type { PackScopedRef } from '@storywarden/shared/domain';
import type { ItemLocationData } from './value-objects/item-location';

/** One owned item where it is, or would be, as a system's rules judge it. */
export type OwnedItemPlacement = { itemRef: PackScopedRef } & ItemLocationData;

/**
 * A system's rules for one character's owned items and prepared powers, as its pinned module's
 * advancement provider sets them for the character's sheet. Each judges one change next to the
 * rest of the collection, so a collection that broke the rules before them never blocks an
 * unrelated change: it names why the rules refuse the change, or answers `null`. A carried item
 * takes no place the rules judge, so carrying an item is always allowed.
 */
export interface OwnedCollectionRules {
  /**
   * Why the rules refuse `item` where it is, next to `others`, the character's other items that
   * are not carried; `null` when they allow it.
   */
  refuseItemPlacement(
    item: OwnedItemPlacement,
    others: readonly OwnedItemPlacement[]
  ): string | null;
  /**
   * Why the rules refuse to prepare `powerRef` next to `others`, the character's other prepared
   * powers; `null` when they allow it.
   */
  refusePreparation(powerRef: PackScopedRef, others: readonly PackScopedRef[]): string | null;
  /**
   * What the rules say about the character's prepared powers, `prepared`, in words for the GM:
   * which powers it may prepare, and how many.
   */
  describePreparation(prepared: readonly PackScopedRef[]): string[];
}

/** The rules of a system that sets none: every change the collection itself allows is legal. */
export const NO_OWNED_COLLECTION_RULES: OwnedCollectionRules = {
  refuseItemPlacement: () => null,
  refusePreparation: () => null,
  describePreparation: () => []
};
