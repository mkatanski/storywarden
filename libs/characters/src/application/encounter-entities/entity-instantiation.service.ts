import type { CombatantRemoval } from '../ports/characters.ports';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeSubjectEffectRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import type { RuntimeSubjectResourceRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-resource.repository';
import type { CompendiumBlueprints } from './compendium-blueprints';
import type { EncounterEntityRepository } from '../../infrastructure/persistence/sqlite-encounter-entity.repository';
import type {
  EncounterBlueprint,
  EntityBlueprintRef,
  InstantiatedEncounterEntity
} from '../../domain/encounter-entity.types';

/**
 * Seeds a new encounter entity's runtime state from its blueprint. No system seeds any state yet,
 * so the actors module passes none.
 */
export interface EncounterEntitySeeder {
  seed(subject: RuntimeSubjectRef, blueprint: EncounterBlueprint): void;
}

/**
 * What `EntityInstantiationService` needs: the entity repository, the blueprints, the combatant
 * removal port, the subject-scoped resources and effects it clears on removal, and optionally a
 * seeder for a new entity's state.
 */
export type EntityInstantiationServiceDeps = {
  entities: EncounterEntityRepository;
  blueprints: Pick<CompendiumBlueprints, 'resolve'>;
  combatants: CombatantRemoval;
  resources: Pick<RuntimeSubjectResourceRepository, 'deleteBySubject'>;
  effects: Pick<RuntimeSubjectEffectRepository, 'deleteBySubject'>;
  seeder?: EncounterEntitySeeder;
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
    const blueprint = this.deps.blueprints.resolve(blueprintRef);
    const entity = this.deps.entities.create({
      encounterId,
      blueprintRef,
      displayName: displayNameOverride ?? blueprint.name,
      summary: blueprint.summary,
      ...(sideKey ? { sideKey } : {}),
      moduleState: blueprint.moduleState ?? {},
      status: 'active'
    });

    this.deps.seeder?.seed(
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
    const removedCombatantIds = this.deps.combatants.removeSubjectCombatants(
      entity.encounterId,
      subject
    );

    this.deps.resources.deleteBySubject(subject);
    this.deps.effects.deleteBySubject(subject);
    this.deps.entities.markRemoved(entityId);

    return {
      entityId,
      removedCombatantIds
    };
  }
}
