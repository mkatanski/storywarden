import { ValueObject } from '@storywarden/shared/domain';
import type { OwnedItemLocation } from '../owned-collection.types';

/** Where an owned item is, as its stored row and its events hold it. */
export type ItemLocationData = { location: OwnedItemLocation; assignmentKey?: string };

/**
 * Where an owned item is: carried, equipped or assigned, with the assignment key that names the
 * slot it takes. A carried item takes no slot, so it keeps no key.
 */
export class ItemLocation extends ValueObject<ItemLocationData> {
  private constructor(value: ItemLocationData) {
    super(value);
  }

  /** The location, with `assignmentKey` unless the item is carried or has no key. */
  static of(location: OwnedItemLocation, assignmentKey?: string): ItemLocation {
    return new ItemLocation(
      location === 'carried' || !assignmentKey ? { location } : { location, assignmentKey }
    );
  }

  /** Where a newly granted item is, and where reconciliation moves an illegal assignment. */
  static carried(): ItemLocation {
    return ItemLocation.of('carried');
  }

  get location(): OwnedItemLocation {
    return this.value.location;
  }

  get assignmentKey(): string | undefined {
    return this.value.assignmentKey;
  }

  get isCarried(): boolean {
    return this.value.location === 'carried';
  }

  /** The location as plain data, the key last and only when there is one. */
  toData(): ItemLocationData {
    return this.value.assignmentKey === undefined
      ? { location: this.value.location }
      : { location: this.value.location, assignmentKey: this.value.assignmentKey };
  }
}
