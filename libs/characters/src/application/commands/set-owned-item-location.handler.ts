import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { OwnedItemNotFoundError } from '../../domain/owned-item-not-found.error';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { CollectionChanges } from './collection-changes';
import { SetOwnedItemLocationCommand } from './set-owned-item-location.command';

/**
 * Moves an owned item of a character in the campaign's scope, once the legality lookup allows it,
 * and logs `owned_item_location_changed`, then refreshes the character's projection
 * (`CollectionChanges`).
 */
@CommandHandler(SetOwnedItemLocationCommand)
export class SetOwnedItemLocationHandler implements ICommandHandler<SetOwnedItemLocationCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections,
    private readonly eventLog: EventLogRepository,
    private readonly changes: CollectionChanges
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, request }: SetOwnedItemLocationCommand): Promise<OwnedItemInstance> {
    const { itemInstanceId, location, assignmentKey } = request;

    return promiseTry(() =>
      this.changes.run(session, () => {
        const existing = this.ownedCollections.getOwnedItem(itemInstanceId);

        if (!existing) {
          throw new OwnedItemNotFoundError(itemInstanceId);
        }

        assertScopedCollectionOwner(this.scope, session, existing.owner);

        const { item: updated, collection } = this.ownedCollections.setItemLocation(session, {
          itemInstanceId,
          location,
          ...(assignmentKey !== undefined ? { assignmentKey } : {})
        });

        this.eventLog.append(
          session.sessionId,
          'owned_item_location_changed',
          {
            itemInstanceId: updated.id,
            owner: updated.owner,
            itemRef: updated.itemRef,
            fromLocation: existing.location,
            toLocation: updated.location,
            ...(existing.assignmentKey ? { fromAssignmentKey: existing.assignmentKey } : {}),
            ...(updated.assignmentKey ? { toAssignmentKey: updated.assignmentKey } : {})
          },
          { visibility: 'public', turn: session.turn }
        );

        return { result: updated, collection, characterId: updated.owner.id };
      })
    );
  }
}
