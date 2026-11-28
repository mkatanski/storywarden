import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { ListOwnedItemsQuery } from './list-owned-items.query';

/** Reads the owned items of a character in the campaign's scope. */
@QueryHandler(ListOwnedItemsQuery)
export class ListOwnedItemsHandler implements IQueryHandler<ListOwnedItemsQuery> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, owner }: ListOwnedItemsQuery): Promise<OwnedItemInstance[]> {
    return promiseTry(() =>
      this.ownedCollections.listOwnedItems(assertScopedCollectionOwner(this.scope, session, owner))
    );
  }
}
