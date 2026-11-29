import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { CharacterScope } from '../characters/character-scope';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { assertScopedCollectionOwner } from '../runtime-subjects';
import { CollectionChanges } from './collection-changes';
import { UnpreparePowerCommand } from './unprepare-power.command';

/**
 * Unprepares a power of a character in the campaign's scope, prepared or not, and logs
 * `power_unprepared`, then refreshes the character's projection (`CollectionChanges`).
 */
@CommandHandler(UnpreparePowerCommand)
export class UnpreparePowerHandler implements ICommandHandler<UnpreparePowerCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly ownedCollections: OwnedCollections,
    private readonly eventLog: EventLogRepository,
    private readonly changes: CollectionChanges
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session, request }: UnpreparePowerCommand): Promise<void> {
    return promiseTry(() => {
      this.changes.run(session, () => {
        const owner = assertScopedCollectionOwner(this.scope, session, request.owner);
        const { collection } = this.ownedCollections.unpreparePower({
          owner,
          powerRef: request.powerRef
        });

        this.eventLog.append(
          session.sessionId,
          'power_unprepared',
          { owner, powerRef: request.powerRef },
          { visibility: 'public', turn: session.turn }
        );

        return { result: undefined, collection, characterId: owner.id };
      });
    });
  }
}
