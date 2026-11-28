import { randomUUID } from 'node:crypto';
import { Inject, Optional } from '@nestjs/common';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { EncounterEntity } from '../../domain/encounter-entity';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { CompendiumBlueprints } from '../encounter-entities/compendium-blueprints';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { EncounterEntitySeeder } from '../ports/encounter-entity-seeder.port';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';

/**
 * Brings the blueprint into the encounter as a new active entity, seeds its runtime state when a
 * seeder is bound, and logs `encounter_entity_instantiated`, in one transaction; then publishes
 * the entity's event.
 */
@CommandHandler(InstantiateEncounterEntityCommand)
export class InstantiateEncounterEntityHandler implements ICommandHandler<InstantiateEncounterEntityCommand> {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly blueprints: CompendiumBlueprints,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher,
    // Nothing binds the seeder, and an optional parameter's type, a union with `undefined`, does
    // not name its token in the decorator metadata.
    @Optional()
    @Inject(EncounterEntitySeeder)
    private readonly seeder?: EncounterEntitySeeder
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
      const blueprint = this.blueprints.resolve(session, blueprintRef);
      const instantiated = EncounterEntity.instantiate({
        id: randomUUID(),
        encounterId,
        blueprintRef,
        displayName: displayNameOverride ?? blueprint.name,
        summary: blueprint.summary,
        ...(sideKey ? { sideKey } : {}),
        moduleState: blueprint.moduleState ?? {}
      });

      this.entities.save(instantiated);
      this.seeder?.seed(instantiated.subject, blueprint);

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
        'public',
        session.turn
      );

      return { entity: instantiated, stored: row };
    });

    this.publisher.mergeObjectContext(entity).commit();
    return stored;
  }
}
