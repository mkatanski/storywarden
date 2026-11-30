import { AggregateRoot, type PackScopedRef } from '@storywarden/shared/domain';
import type { OwnedCollectionRules, OwnedItemPlacement } from './owned-collection-rules';
import type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef,
  ItemMovedToCarried,
  OwnedItemInstance,
  RemovedPreparedPower
} from './owned-collection.types';
import { OwnedCollectionReconciledEvent } from './events/owned-collection-reconciled.event';
import { OwnedItemGrantedEvent } from './events/owned-item-granted.event';
import { OwnedItemLocationChangedEvent } from './events/owned-item-location-changed.event';
import { PowerPreparedEvent } from './events/power-prepared.event';
import { PowerUnpreparedEvent } from './events/power-unprepared.event';
import { InvalidOwnedCollectionChangeError } from './invalid-owned-collection-change.error';
import { OwnedItem } from './owned-item';
import { OwnedItemNotFoundError } from './owned-item-not-found.error';
import { ItemLocation } from './value-objects/item-location';
import { PackRef } from './value-objects/pack-ref';

/** Every event `OwnedCollection` applies. */
export type OwnedCollectionEvent =
  | OwnedItemGrantedEvent
  | OwnedItemLocationChangedEvent
  | PowerPreparedEvent
  | PowerUnpreparedEvent
  | OwnedCollectionReconciledEvent;

/** Why a reconciliation unprepares a power the character's advancement no longer grants. */
const NO_LONGER_GRANTED = 'no longer granted';

/** Where `item` is, as the rules judge it. */
function placementOf(item: OwnedItem, at: ItemLocation = item.location): OwnedItemPlacement {
  return { itemRef: item.itemRef.toData(), ...at.toData() };
}

/**
 * What one character owns: its item instances, each carried, equipped or assigned, and the powers
 * it has prepared. Only a granted power can be prepared, and an item moves or a power is prepared
 * only where the pinned module's rules (`OwnedCollectionRules`) allow it next to the rest of the
 * collection. A reconciliation after a sheet reload brings the collection in line with the
 * reloaded sheet: it moves every item the rules no longer allow where it is back to carried, and
 * unprepares every power that is no longer granted or that the rules no longer allow. It is not
 * part of `Character`: a sheet reload and an item move never need each other's invariants, and
 * the reload reconciles both in one transaction. The repository writes what the events changed,
 * one statement each, in order.
 */
export class OwnedCollection extends AggregateRoot<OwnedCollectionEvent> {
  private readonly items: Map<string, OwnedItem>;
  private preparedPowerRefs: PackRef[];

  private constructor(
    readonly owner: CharacterOwnerRef,
    items: readonly OwnedItem[],
    preparedPowerRefs: readonly PackScopedRef[]
  ) {
    super(owner.id);
    this.items = new Map(items.map((item) => [item.id, item] as const));
    this.preparedPowerRefs = preparedPowerRefs.map((powerRef) => PackRef.of(powerRef));
  }

  /** The collection as stored: its items oldest first, and its prepared powers in stored order. */
  static restore(
    owner: CharacterOwnerRef,
    items: readonly OwnedItemInstance[],
    preparedPowerRefs: readonly PackScopedRef[]
  ): OwnedCollection {
    return new OwnedCollection(
      owner,
      items.map((item) => OwnedItem.of(item)),
      preparedPowerRefs
    );
  }

  /** The item; `OwnedItemNotFoundError` when the collection holds none with the id. */
  item(itemInstanceId: string): OwnedItem {
    const item = this.items.get(itemInstanceId);

    if (!item) {
      throw new OwnedItemNotFoundError(itemInstanceId);
    }

    return item;
  }

  /** The prepared powers, in stored order, then the ones prepared since. */
  preparedPowers(): PackScopedRef[] {
    return this.preparedPowerRefs.map((powerRef) => powerRef.toData());
  }

  /** Grants `quantity` of `itemRef` as the new carried item instance `itemInstanceId`. */
  grantItem(itemInstanceId: string, itemRef: PackScopedRef, quantity: number): void {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw InvalidOwnedCollectionChangeError.quantity();
    }

    this.apply(new OwnedItemGrantedEvent(this.owner, itemInstanceId, itemRef, quantity));
  }

  /** Moves the item to `to`, where `rules` must allow it next to the other placed items. */
  moveItem(itemInstanceId: string, to: ItemLocation, rules: OwnedCollectionRules): void {
    const item = this.item(itemInstanceId);
    const refusal = to.isCarried
      ? null
      : rules.refuseItemPlacement(placementOf(item, to), this.placementsBut(item.id));

    if (refusal !== null) {
      throw InvalidOwnedCollectionChangeError.placementRefused(
        item.itemRef.toData(),
        to.toData(),
        refusal
      );
    }

    this.apply(
      new OwnedItemLocationChangedEvent(
        this.owner,
        item.id,
        item.itemRef.toData(),
        item.location.toData(),
        to.toData()
      )
    );
  }

  /**
   * Prepares a power among `grantedPowerRefs` that `rules` allow next to the other prepared
   * powers. A power that is prepared already stays prepared.
   */
  preparePower(
    powerRef: PackScopedRef,
    grantedPowerRefs: readonly PackScopedRef[],
    rules: OwnedCollectionRules
  ): void {
    if (!grantedPowerRefs.some((granted) => PackRef.of(powerRef).is(granted))) {
      throw InvalidOwnedCollectionChangeError.powerNotGranted(powerRef);
    }

    const others = this.preparedPowers().filter((prepared) => !PackRef.of(powerRef).is(prepared));
    const refusal = rules.refusePreparation(powerRef, others);

    if (refusal !== null) {
      throw InvalidOwnedCollectionChangeError.preparationRefused(powerRef, refusal);
    }

    this.apply(new PowerPreparedEvent(this.owner, powerRef));
  }

  /** Unprepares the power, prepared or not. */
  unpreparePower(powerRef: PackScopedRef): void {
    this.apply(new PowerUnpreparedEvent(this.owner, powerRef));
  }

  /**
   * Brings the collection in line with `rules` and `grantedPowerRefs`. It walks the items that are
   * not carried oldest first, keeps each one `rules` allow next to the ones it kept before, and
   * moves the others back to carried; then it walks the prepared powers in order (by kind, then
   * id), unprepares each one that is not granted, keeps each one `rules` allow next to the ones it
   * kept before, and unprepares the others. So an item or power the rules refuse on its own always
   * goes, and over a limit the first ones in that order stay.
   */
  reconcile(
    grantedPowerRefs: readonly PackScopedRef[],
    rules: OwnedCollectionRules
  ): CharacterCollectionsReconciliation {
    const reconciliation = {
      itemsMovedToCarried: this.reconcileItems(rules),
      removedPreparedPowers: this.reconcilePowers(grantedPowerRefs, rules)
    };

    this.apply(new OwnedCollectionReconciledEvent(this.owner, reconciliation));
    return reconciliation;
  }

  /** Where the items other than `itemInstanceId` that are not carried are, oldest first. */
  private placementsBut(itemInstanceId: string): OwnedItemPlacement[] {
    return [...this.items.values()]
      .filter((item) => item.id !== itemInstanceId && !item.location.isCarried)
      .map((item) => placementOf(item));
  }

  private reconcileItems(rules: OwnedCollectionRules): ItemMovedToCarried[] {
    const kept: OwnedItemPlacement[] = [];
    const moved: ItemMovedToCarried[] = [];

    for (const item of [...this.items.values()]) {
      const { location, assignmentKey } = item.location.toData();

      if (location === 'carried') {
        continue;
      }

      const from = assignmentKey === undefined ? { location } : { location, assignmentKey };

      const placement = placementOf(item);
      const reason = rules.refuseItemPlacement(placement, kept);

      if (reason === null) {
        kept.push(placement);
        continue;
      }

      this.apply(
        new OwnedItemLocationChangedEvent(
          this.owner,
          item.id,
          placement.itemRef,
          from,
          ItemLocation.carried().toData()
        )
      );
      moved.push({
        itemInstanceId: item.id,
        itemRef: placement.itemRef,
        from,
        reason
      });
    }

    return moved;
  }

  private reconcilePowers(
    grantedPowerRefs: readonly PackScopedRef[],
    rules: OwnedCollectionRules
  ): RemovedPreparedPower[] {
    const kept: PackScopedRef[] = [];
    const removed: RemovedPreparedPower[] = [];

    for (const powerRef of this.preparedPowers()) {
      const reason = grantedPowerRefs.some((granted) => PackRef.of(powerRef).is(granted))
        ? rules.refusePreparation(powerRef, kept)
        : NO_LONGER_GRANTED;

      if (reason === null) {
        kept.push(powerRef);
        continue;
      }

      this.unpreparePower(powerRef);
      removed.push({ powerRef, reason });
    }

    return removed;
  }

  protected onOwnedItemGrantedEvent(event: OwnedItemGrantedEvent): void {
    this.items.set(
      event.itemInstanceId,
      OwnedItem.granted(event.itemInstanceId, event.itemRef, event.quantity)
    );
  }

  protected onOwnedItemLocationChangedEvent(event: OwnedItemLocationChangedEvent): void {
    const item = this.item(event.itemInstanceId);

    this.items.set(item.id, item.at(ItemLocation.of(event.to.location, event.to.assignmentKey)));
  }

  protected onPowerPreparedEvent({ powerRef }: PowerPreparedEvent): void {
    if (!this.preparedPowerRefs.some((prepared) => prepared.is(powerRef))) {
      this.preparedPowerRefs = [...this.preparedPowerRefs, PackRef.of(powerRef)];
    }
  }

  protected onPowerUnpreparedEvent({ powerRef }: PowerUnpreparedEvent): void {
    this.preparedPowerRefs = this.preparedPowerRefs.filter((prepared) => !prepared.is(powerRef));
  }
}
