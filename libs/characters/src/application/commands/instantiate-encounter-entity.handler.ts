import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { EncounterEntity } from '../../domain/encounter-entity';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { CompendiumBlueprints } from '../encounter-entities/compendium-blueprints';
import { EncounterEntityScope } from '../encounter-entities/encounter-entity-scope';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';

/**
 * Brings the blueprint into the encounter as a new active entity of the session, which starts
 * without runtime state, and logs `encounter_entity_instantiated`, in one transaction; then
 * publishes the entity's event. The encounter may be one the session started and is still going,
 * or one no combat has started yet.
 */
@CommandHandler(InstantiateEncounterEntityCommand)
export class InstantiateEncounterEntityHandler implements ICommandHandler<InstantiateEncounterEntityCommand> {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly scope: EncounterEntityScope,
    private readonly blueprints: CompendiumBlueprints,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: InstantiateEncounterEntityCommand): Promise<InstantiatedEncounterEntity> {
    return promiseTry(() => this.instantiate(command));
  }

  private instantiate({
    session,
    request
  }: InstantiateEncounterEntityCommand): InstantiatedEncounterEntity {
    const { encounterId, blueprintRef, displayNameOverride, sideKey } = request;
    const { entity, stored } = this.transactions.run(() => {
      this.scope.assertJoinable(session, encounterId);

      const blueprint = this.blueprints.resolve(session, blueprintRef);
      const instantiated = EncounterEntity.instantiate({
        id: randomUUID(),
        sessionId: session.sessionId,
        encounterId,
        blueprintRef,
        displayName: displayNameOverride ?? blueprint.name,
        summary: blueprint.summary,
        ...(sideKey ? { sideKey } : {}),
        moduleState: blueprint.moduleState ?? {}
      });

      this.entities.save(instantiated);

      const row = this.entities.get(instantiated.id);

      if (!row) {
        throw new EncounterEntityNotFoundError(instantiated.id);
      }

      this.eventLog.append(
        session.sessionId,
        'encounter_entity_instantiated',
        {
          entityId: row.id,
          encounterId: row.encounterId,
          blueprintRef: row.blueprintRef,
          displayName: row.displayName,
          summary: row.summary,
          ...(row.sideKey ? { sideKey: row.sideKey } : {})
        },
        { visibility: 'public', turn: session.turn }
      );

      return { entity: instantiated, stored: row };
    });

    this.publisher.mergeObjectContext(entity).commit();
    return stored;
  }
}
