import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { ItemLocation } from './item-location';

describe('ItemLocation', () => {
  it('keeps the assignment key of an item that is equipped or assigned', () => {
    const location = ItemLocation.of('equipped', 'armor');

    expect(location.location).toBe('equipped');
    expect(location.assignmentKey).toBe('armor');
    expect(location.isCarried).toBe(false);
    expect(location.toData()).toEqual({ location: 'equipped', assignmentKey: 'armor' });
  });

  it('keeps no key for a carried item, nor an empty one', () => {
    expect(ItemLocation.of('carried', 'armor').toData()).toEqual({ location: 'carried' });
    expect(ItemLocation.of('assigned', '').toData()).toEqual({ location: 'assigned' });
    expect(ItemLocation.of('assigned').assignmentKey).toBeUndefined();
    expect(ItemLocation.carried().isCarried).toBe(true);
  });

  it('is equal to a location with the same place and key', () => {
    expect(ItemLocation.of('equipped', 'armor').equals(ItemLocation.of('equipped', 'armor'))).toBe(
      true
    );
    expect(ItemLocation.of('equipped', 'armor').equals(ItemLocation.of('equipped', 'shield'))).toBe(
      false
    );
    expect(ItemLocation.of('carried', 'armor').equals(ItemLocation.carried())).toBe(true);
  });
});
