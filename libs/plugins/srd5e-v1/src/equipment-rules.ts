import type { OwnedItemPlacement } from '@storywarden/characters';
import type { Srd5eLookup } from './lookup';

/**
 * Whether the item, where it is, is a worn suit of armor or a wielded shield: an equipped item
 * whose compendium record is armor or a shield. An item the compendium lacks is neither.
 */
function wornAs(lookup: Srd5eLookup, placement: OwnedItemPlacement): 'armor' | 'shield' | null {
  if (placement.location !== 'equipped' || placement.itemRef.kind !== 'item') {
    return null;
  }

  const itemType = lookup.findItem(placement.itemRef.id)?.itemType;

  return itemType === 'armor' || itemType === 'shield' ? itemType : null;
}

/**
 * Why the rules refuse `item` where it is next to `others`, or `null`: a character wears one suit
 * of armor and wields one shield at a time (SRD 5.2.1, "Armor": one at a time), whatever
 * assignment key each is equipped under.
 */
export function refuseSecondArmorOrShield(
  lookup: Srd5eLookup,
  item: OwnedItemPlacement,
  others: readonly OwnedItemPlacement[]
): string | null {
  const worn = wornAs(lookup, item);
  const other = worn ? others.find((placement) => wornAs(lookup, placement) === worn) : undefined;

  if (!worn || !other) {
    return null;
  }

  const what = worn === 'armor' ? 'wears one suit of armor' : 'wields one shield';

  return `a character ${what} at a time, and ${other.itemRef.id} is equipped; move it to carried first`;
}
