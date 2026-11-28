import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterOwnerRef } from '../owned-collection.types';

/** `owner` was granted `quantity` of `itemRef` as the item instance `itemInstanceId`, carried. */
export class OwnedItemGrantedEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly itemInstanceId: string,
    readonly itemRef: PackScopedRef,
    readonly quantity: number
  ) {}
}
