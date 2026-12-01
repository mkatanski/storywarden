import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import {
  mostRestrictiveVisibility,
  type SessionContext,
  type TurnMetadata
} from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { EncounterBlueprintNotInstantiableError } from '../../domain/encounter-blueprint-not-instantiable.error';
import { EncounterEntity } from '../../domain/encounter-entity';
import { EncounterEntityDerivedCacheError } from '../../domain/encounter-entity-derived-cache.error';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import { CompendiumBlueprints } from '../encounter-entities/compendium-blueprints';
import { EncounterEntityScope } from '../encounter-entities/encounter-entity-scope';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import { RuntimeSubjectSheets, type RuntimeSubjectSheet } from '../runtime-subject-sheets';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';

/**
 * Brings the blueprint into the encounter as a new active entity of the session, starts its runtime
 * resources from the pinned module's resource definitions against its module state and derived
 * cache, and logs `encounter_entity_instantiated` and then
 * `encounter_entity_resources_initialized`, in one transaction and turn; then publishes the
 * entity's events and its state's. The encounter may be one the session started and is still
 * going, or one no combat has started yet. A creature whose derived cache the module's provider
 * cannot compute is refused, and nothing is written.
 */
@CommandHandler(InstantiateEncounterEntityCommand)
export class InstantiateEncounterEntityHandler implements ICommandHandler<InstantiateEncounterEntityCommand> {
  // Nest injects each collaborator by type, so they come one by one.
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly scope: EncounterEntityScope,
    private readonly blueprints: CompendiumBlueprints,
    private readonly systems: CharactersSystemSource,
    private readonly sheets: RuntimeSubjectSheets,
    private readonly states: RuntimeSubjectStateRepository,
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
    const { entity, state, stored } = this.transactions.run(() => {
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

      // One read of the turn for the whole instantiation, so both audit entries name the same turn.
      const turn = session.turn;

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
        { visibility: 'public', turn }
      );

      return {
        entity: instantiated,
        state: this.initializeResources(session, turn, row),
        stored: row
      };
    });

    this.publisher.mergeObjectContext(entity).commit();
    this.publisher.mergeObjectContext(state).commit();
    return stored;
  }

  /**
   * Starts the entity's resources and logs them, values included, in their own entry, with the
   * most restrictive visibility of the resources, so the public instantiation entry never carries
   * a hidden value. A module that defines no resources starts none, and nothing is logged.
   */
  private initializeResources(
    session: SessionContext,
    turn: TurnMetadata | undefined,
    entity: InstantiatedEncounterEntity
  ): RuntimeSubjectState {
    const state = this.states.load({ kind: 'encounter_entity', id: entity.id });
    const resources = state.initializeResources(
      this.systems.get(session.system),
      this.sheetOf(session, entity)
    );

    this.states.save(state);

    if (resources.length > 0) {
      this.eventLog.append(
        session.sessionId,
        'encounter_entity_resources_initialized',
        { entityId: entity.id, resources },
        {
          visibility: mostRestrictiveVisibility(resources.map(({ visibility }) => visibility)),
          turn
        }
      );
    }

    return state;
  }

  /**
   * The entity's sheet. A derived cache the module's provider cannot compute refuses the blueprint
   * with `EncounterBlueprintNotInstantiableError`, which names the blueprint rather than the entity
   * the refusal rolls back.
   */
  private sheetOf(
    session: SessionContext,
    entity: InstantiatedEncounterEntity
  ): RuntimeSubjectSheet {
    try {
      return this.sheets.ofEntity(session, entity);
    } catch (error) {
      if (error instanceof EncounterEntityDerivedCacheError) {
        throw new EncounterBlueprintNotInstantiableError(entity.blueprintRef, error);
      }

      throw error;
    }
  }
}
