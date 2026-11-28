import { AggregateRoot, type PackScopedRef } from '@storywarden/shared/domain';
import type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef,
  IllegalItemAssignment,
  OwnedItemInstance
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

/** Every event `OwnedCollection` applies. */
export type OwnedCollectionEvent =
  | OwnedItemGrantedEvent
  | OwnedItemLocationChangedEvent
  | PowerPreparedEvent
  | PowerUnpreparedEvent
  | OwnedCollectionReconciledEvent;

/** What a reconciliation of the collection judges by: the granted powers, and the legality rules. */
export type CollectionReconciliationRules = {
  grantedPowerRefs: readonly PackScopedRef[];
  isItemAssignmentLegal: (item: OwnedItem) => boolean;
  isPreparationLegal: (powerRef: PackScopedRef) => boolean;
};

function samePowerRef(left: PackScopedRef, right: PackScopedRef): boolean {
  return left.kind === right.kind && left.id === right.id;
}

/**
 * What one character owns: its item instances, each carried, equipped or assigned, and the powers
 * it has prepared. Only a granted power can be prepared, and an item moves only where the module's
 * legality rules allow (the caller judges that). A reconciliation after a sheet reload moves
 * every item whose assignment became illegal back to carried, and unprepares every power that is
 * no longer granted or legal. It is not part of `Character`: a sheet reload and an item move never
 * need each other's invariants, and the reload reconciles both in one transaction. The repository
 * writes what the events changed, one statement each, in order.
 */
export class OwnedCollection extends AggregateRoot<OwnedCollectionEvent> {
  private readonly items: Map<string, OwnedItem>;
  private preparedPowerRefs: PackScopedRef[];

  private constructor(
    readonly owner: CharacterOwnerRef,
    items: readonly OwnedItem[],
    preparedPowerRefs: readonly PackScopedRef[]
  ) {
    super(owner.id);
    this.items = new Map(items.map((item) => [item.id, item] as const));
    this.preparedPowerRefs = [...preparedPowerRefs];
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
    return [...this.preparedPowerRefs];
  }

  /** Grants `quantity` of `itemRef` as the new carried item instance `itemInstanceId`. */
  grantItem(itemInstanceId: string, itemRef: PackScopedRef, quantity: number): void {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw InvalidOwnedCollectionChangeError.quantity();
    }

    this.apply(new OwnedItemGrantedEvent(this.owner, itemInstanceId, itemRef, quantity));
  }

  /** Moves the item to `to`, once `assertLegal`, the module's legality rule, let it. */
  moveItem(itemInstanceId: string, to: ItemLocation, assertLegal: (item: OwnedItem) => void): void {
    const item = this.item(itemInstanceId);

    assertLegal(item);
    this.apply(
      new OwnedItemLocationChangedEvent(
        this.owner,
        item.id,
        item.itemRef,
        item.location.toData(),
        to.toData()
      )
    );
  }

  /**
   * Prepares a power among `grantedPowerRefs`, once `assertLegal`, given the powers prepared so
   * far, let it. A power that is prepared already stays prepared.
   */
  preparePower(
    powerRef: PackScopedRef,
    grantedPowerRefs: readonly PackScopedRef[],
    assertLegal: (preparedPowerRefs: PackScopedRef[]) => void
  ): void {
    if (!grantedPowerRefs.some((granted) => samePowerRef(granted, powerRef))) {
      throw InvalidOwnedCollectionChangeError.powerNotGranted(powerRef);
    }

    assertLegal(this.preparedPowers());
    this.apply(new PowerPreparedEvent(this.owner, powerRef));
  }

  /** Unprepares the power, prepared or not. */
  unpreparePower(powerRef: PackScopedRef): void {
    this.apply(new PowerUnpreparedEvent(this.owner, powerRef));
  }

  /**
   * Moves every item that is not carried and whose assignment `rules` judge illegal back to
   * carried, then unprepares every power that is no longer granted or legal to prepare.
   */
  reconcile(rules: CollectionReconciliationRules): CharacterCollectionsReconciliation {
    const illegalAssignments: IllegalItemAssignment[] = [];
    const removedPreparedPowers: PackScopedRef[] = [];

    for (const item of [...this.items.values()]) {
      const from = item.location.toData();

      if (from.location === 'carried' || rules.isItemAssignmentLegal(item)) {
        continue;
      }

      this.moveItem(item.id, ItemLocation.carried(), () => undefined);
      illegalAssignments.push({
        itemInstanceId: item.id,
        fromLocation: from.location,
        ...(from.assignmentKey ? { assignmentKey: from.assignmentKey } : {})
      });
    }

    for (const powerRef of this.preparedPowers()) {
      if (
        rules.grantedPowerRefs.some((granted) => samePowerRef(granted, powerRef)) &&
        rules.isPreparationLegal(powerRef)
      ) {
        continue;
      }

      this.unpreparePower(powerRef);
      removedPreparedPowers.push(powerRef);
    }

    const reconciliation = { illegalAssignments, removedPreparedPowers };

    this.apply(new OwnedCollectionReconciledEvent(this.owner, reconciliation));
    return reconciliation;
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
    if (!this.preparedPowerRefs.some((prepared) => samePowerRef(prepared, powerRef))) {
      this.preparedPowerRefs = [...this.preparedPowerRefs, powerRef];
    }
  }

  protected onPowerUnpreparedEvent({ powerRef }: PowerUnpreparedEvent): void {
    this.preparedPowerRefs = this.preparedPowerRefs.filter(
      (prepared) => !samePowerRef(prepared, powerRef)
    );
  }
}
