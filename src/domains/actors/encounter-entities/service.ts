import type { EntityBlueprintRef } from './types.js';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import type { EncounterEntityRepository } from './encounter-entity-repository.js';
import type { InstantiatedEncounterEntity } from './types.js';

type EncounterBlueprint = {
  name: string;
  summary: string[];
  moduleState?: Record<string, unknown>;
};

/**
 * What `EntityInstantiationService` needs: the entity repository, plus the blueprint lookup and the
 * subject-state steps that composition fills in today.
 */
export type EntityInstantiationServiceDeps = {
  entities: EncounterEntityRepository;
  resolveBlueprint: (blueprintRef: EntityBlueprintRef) => EncounterBlueprint;
  seedSubjectState: (subject: RuntimeSubjectRef, blueprint: EncounterBlueprint) => void;
  removeCombatantsForSubject: (subject: RuntimeSubjectRef) => string[];
  clearResources: (subject: RuntimeSubjectRef) => void;
  clearEffects: (subject: RuntimeSubjectRef) => void;
};

export type InstantiateEncounterEntityInput = {
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayNameOverride?: string;
  sideKey?: string;
};

export type RemoveEncounterEntityInput = { entityId: string; reasonCode: string };

/**
 * Instantiates encounter entities from compendium blueprints, and removes them again together with
 * their combatants and subject-scoped state.
 */
export class EntityInstantiationService {
  constructor(private readonly deps: EntityInstantiationServiceDeps) {}

  getEntity(entityId: string): InstantiatedEncounterEntity | null {
    return this.deps.entities.get(entityId);
  }

  listEncounterEntities(encounterId: string): InstantiatedEncounterEntity[] {
    return this.deps.entities.listByEncounter(encounterId);
  }

  instantiate({
    encounterId,
    blueprintRef,
    displayNameOverride,
    sideKey
  }: InstantiateEncounterEntityInput): {
    entity: InstantiatedEncounterEntity;
  } {
    const blueprint = this.deps.resolveBlueprint(blueprintRef);
    const entity = this.deps.entities.create({
      encounterId,
      blueprintRef,
      displayName: displayNameOverride ?? blueprint.name,
      summary: blueprint.summary,
      ...(sideKey ? { sideKey } : {}),
      moduleState: blueprint.moduleState ?? {},
      status: 'active'
    });

    this.deps.seedSubjectState(
      {
        kind: 'encounter_entity',
        id: entity.id
      },
      blueprint
    );

    return {
      entity
    };
  }

  /** Removes the entity's combatants, clears its resources and effects, then marks it removed. */
  remove({ entityId }: RemoveEncounterEntityInput): {
    entityId: string;
    removedCombatantIds: string[];
  } {
    const entity = this.deps.entities.get(entityId);

    if (!entity) {
      throw new Error(`Encounter entity not found: ${entityId}`);
    }

    const subject = {
      kind: 'encounter_entity',
      id: entityId
    } as const;
    const removedCombatantIds = this.deps.removeCombatantsForSubject(subject);

    this.deps.clearResources(subject);
    this.deps.clearEffects(subject);
    this.deps.entities.markRemoved(entityId);

    return {
      entityId,
      removedCombatantIds
    };
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createEntityInstantiationService(
  deps: EntityInstantiationServiceDeps
): EntityInstantiationService {
  return new EntityInstantiationService(deps);
}
