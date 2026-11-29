import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterOwnerRef } from '../owned-collection.types';
import type { ItemLocationData } from '../value-objects/item-location';

/** `owner`'s item instance `itemInstanceId` of `itemRef` moved from `from` to `to`. */
export class OwnedItemLocationChangedEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly itemInstanceId: string,
    readonly itemRef: PackScopedRef,
    readonly from: ItemLocationData,
    readonly to: ItemLocationData
  ) {}
}
