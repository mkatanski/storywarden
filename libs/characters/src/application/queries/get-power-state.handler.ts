import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { PowerStateView } from '../../domain/owned-collection.types';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { GetPowerStateQuery } from './get-power-state.query';

/** Reads the granted and the prepared powers of a character in the campaign's scope. */
@QueryHandler(GetPowerStateQuery)
export class GetPowerStateHandler implements IQueryHandler<GetPowerStateQuery> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, owner }: GetPowerStateQuery): Promise<PowerStateView> {
    return promiseTry(() =>
      this.ownedCollections.listPowerState(
        session,
        assertScopedCollectionOwner(this.scope, session, owner)
      )
    );
  }
}
