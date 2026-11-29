import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import { EncounterEntityScope } from '../encounter-entities/encounter-entity-scope';
import { CombatantRemoval } from '../ports/combatant-removal.port';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import {
  RemoveEncounterEntityCommand,
  type EncounterEntityRemoval
} from './remove-encounter-entity.command';

/**
 * Removes the entity, which must belong to the session: its combatants through combat's port,
 * discards its runtime state, marks it removed and logs `encounter_entity_removed`, in one
 * transaction; then publishes the events of its state and of the entity. An entity of another
 * session is refused before anything is read for the removal. Outside a turn, an entity that still
 * has combatants is refused by the port, and nothing is written.
 */
@CommandHandler(RemoveEncounterEntityCommand)
export class RemoveEncounterEntityHandler implements ICommandHandler<RemoveEncounterEntityCommand> {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly scope: EncounterEntityScope,
    private readonly combatants: CombatantRemoval,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: RemoveEncounterEntityCommand): Promise<EncounterEntityRemoval> {
    return promiseTry(() => this.remove(command));
  }

  private remove({ session, request }: RemoveEncounterEntityCommand): EncounterEntityRemoval {
    const { entityId, reasonCode } = request;
    const { entity, state, removal } = this.transactions.run(() => {
      this.scope.require(session, entityId);

      const loaded = this.entities.load(entityId);

      if (!loaded) {
        throw new EncounterEntityNotFoundError(entityId);
      }

      // One read of the turn for the whole removal, after the entity is found: the combatants'
      // progression record and the audit entry name the same turn, and reading it may read the
      // session's turn context file.
      const turn = session.turn;
      const removedCombatantIds = this.combatants.removeSubjectCombatants(
        session,
        turn,
        loaded.encounterId,
        loaded.subject
      );
      // Loading parses the entity's state rows before the deletes, so a corrupt row fails removal.
      const discarded = this.states.load(loaded.subject);

      discarded.discard();
      this.states.save(discarded);
      loaded.remove(reasonCode, removedCombatantIds);
      this.entities.save(loaded);

      const result = { entityId, removedCombatantIds };

      this.eventLog.append(
        session.sessionId,
        'encounter_entity_removed',
        { ...result, reasonCode },
        { visibility: 'public', turn }
      );

      return { entity: loaded, state: discarded, removal: result };
    });

    this.publisher.mergeObjectContext(state).commit();
    this.publisher.mergeObjectContext(entity).commit();
    return removal;
  }
}
