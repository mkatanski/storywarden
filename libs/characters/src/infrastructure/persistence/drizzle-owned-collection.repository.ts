import { Injectable } from '@nestjs/common';
import { DrizzleDatabase } from '@storywarden/core/database';
import { OwnedCollectionRepository } from '../../application/ports/owned-collection.repository';
import { OwnedCollectionReconciledEvent } from '../../domain/events/owned-collection-reconciled.event';
import { OwnedItemGrantedEvent } from '../../domain/events/owned-item-granted.event';
import { OwnedItemLocationChangedEvent } from '../../domain/events/owned-item-location-changed.event';
import { PowerPreparedEvent } from '../../domain/events/power-prepared.event';
import { PowerUnpreparedEvent } from '../../domain/events/power-unprepared.event';
import { OwnedCollection, type OwnedCollectionEvent } from '../../domain/owned-collection';
import type { CharacterOwnerRef } from '../../domain/owned-collection.types';
import { DrizzleOwnedItemRepository } from './drizzle-owned-item.repository';
import { DrizzlePreparedPowerRepository } from './drizzle-prepared-power.repository';

/**
 * Each character's owned collection in `owned_item_instances` and `prepared_power_states`, on the
 * Drizzle client `DatabaseModule` provides, through the two tables' adapters. Saving writes one
 * statement per event, in order: the statements the collection service wrote before.
 */
@Injectable()
export class DrizzleOwnedCollectionRepository extends OwnedCollectionRepository {
  private readonly items: DrizzleOwnedItemRepository;
  private readonly preparedPowers: DrizzlePreparedPowerRepository;

  constructor(database: DrizzleDatabase) {
    super();
    this.items = new DrizzleOwnedItemRepository(database);
    this.preparedPowers = new DrizzlePreparedPowerRepository(database);
  }

  override load(owner: CharacterOwnerRef): OwnedCollection {
    return OwnedCollection.restore(
      owner,
      this.items.listByOwner(owner),
      this.preparedPowers.listByOwner(owner).map((prepared) => prepared.powerRef)
    );
  }

  override save(collection: OwnedCollection): void {
    for (const event of collection.getUncommittedEvents()) {
      this.write(event);
    }
  }

  /** The one statement that stores what `event` changed, if it changed anything. */
  private write(event: OwnedCollectionEvent): void {
    if (event instanceof OwnedItemGrantedEvent) {
      this.items.create({
        id: event.itemInstanceId,
        owner: event.owner,
        itemRef: event.itemRef,
        quantity: event.quantity,
        location: 'carried',
        moduleState: {}
      });
    } else if (event instanceof OwnedItemLocationChangedEvent) {
      this.items.updateLocation({
        id: event.itemInstanceId,
        location: event.to.location,
        ...(event.to.assignmentKey === undefined ? {} : { assignmentKey: event.to.assignmentKey })
      });
    } else if (event instanceof PowerPreparedEvent) {
      this.preparedPowers.create({ owner: event.owner, powerRef: event.powerRef });
    } else if (event instanceof PowerUnpreparedEvent) {
      this.preparedPowers.delete(event.owner, event.powerRef);
    } else if (event instanceof OwnedCollectionReconciledEvent) {
      // Its moves and unpreparations are events of their own; it writes nothing.
    } else {
      // An event the collection applies says here what it writes, or this does not compile.
      const unwritten: never = event;
      return unwritten;
    }
  }
}
