import { Entity, type PackScopedRef } from '@storywarden/shared/domain';
import type { OwnedItemInstance } from './owned-collection.types';
import { ItemLocation } from './value-objects/item-location';
import { PackRef } from './value-objects/pack-ref';

/**
 * One item instance a character owns: what it is, how many, and where it is. Only its
 * `OwnedCollection` moves it.
 */
export class OwnedItem extends Entity {
  private constructor(
    id: string,
    readonly itemRef: PackRef,
    readonly quantity: number,
    readonly location: ItemLocation
  ) {
    super(id);
  }

  /** The item as its stored row holds it. */
  static of(
    item: Pick<OwnedItemInstance, 'id' | 'itemRef' | 'quantity' | 'location' | 'assignmentKey'>
  ): OwnedItem {
    return new OwnedItem(
      item.id,
      PackRef.of(item.itemRef),
      item.quantity,
      ItemLocation.of(item.location, item.assignmentKey)
    );
  }

  /** A newly granted item, carried. */
  static granted(id: string, itemRef: PackScopedRef, quantity: number): OwnedItem {
    return new OwnedItem(id, PackRef.of(itemRef), quantity, ItemLocation.carried());
  }

  /** The same item at `location`. */
  at(location: ItemLocation): OwnedItem {
    return new OwnedItem(this.id, this.itemRef, this.quantity, location);
  }
}
