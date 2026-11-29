import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { CollectionChanges } from './collection-changes';
import { GrantOwnedItemCommand } from './grant-owned-item.command';

/**
 * Grants the item to a character in the campaign's scope and logs `owned_item_granted`, then
 * refreshes the character's projection (`CollectionChanges`).
 */
@CommandHandler(GrantOwnedItemCommand)
export class GrantOwnedItemHandler implements ICommandHandler<GrantOwnedItemCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections,
    private readonly eventLog: EventLogRepository,
    private readonly changes: CollectionChanges
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, request }: GrantOwnedItemCommand): Promise<OwnedItemInstance> {
    return promiseTry(() =>
      this.changes.run(session, () => {
        const { item, collection } = this.ownedCollections.grantItem({
          owner: assertScopedCollectionOwner(this.scope, session, request.owner),
          itemRef: request.itemRef,
          quantity: request.quantity
        });

        this.eventLog.append(
          session.sessionId,
          'owned_item_granted',
          {
            itemInstanceId: item.id,
            owner: item.owner,
            itemRef: item.itemRef,
            quantity: item.quantity
          },
          { visibility: 'public', turn: session.turn }
        );

        return { result: item, collection, characterId: item.owner.id };
      })
    );
  }
}
