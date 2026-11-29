import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import type { PreparedPowerState } from '../../domain/owned-collection.types';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { CollectionChanges } from './collection-changes';
import { PreparePowerCommand } from './prepare-power.command';

/**
 * Prepares a granted power of a character in the campaign's scope, once the legality lookup allows
 * it, and logs `power_prepared`, then refreshes the character's projection (`CollectionChanges`).
 */
@CommandHandler(PreparePowerCommand)
export class PreparePowerHandler implements ICommandHandler<PreparePowerCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections,
    private readonly eventLog: EventLogRepository,
    private readonly changes: CollectionChanges
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, request }: PreparePowerCommand): Promise<PreparedPowerState> {
    return promiseTry(() =>
      this.changes.run(session, () => {
        const { prepared, collection } = this.ownedCollections.preparePower(session, {
          owner: assertScopedCollectionOwner(this.scope, session, request.owner),
          powerRef: request.powerRef
        });

        this.eventLog.append(
          session.sessionId,
          'power_prepared',
          { owner: prepared.owner, powerRef: prepared.powerRef },
          { visibility: 'public', turn: session.turn }
        );

        return { result: prepared, collection, characterId: prepared.owner.id };
      })
    );
  }
}
