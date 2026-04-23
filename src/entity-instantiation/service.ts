import type { EntityBlueprintRef } from '../capabilities/types.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { EncounterEntityRepository } from '../db/repositories/encounter-entity-repository.js';
import type { InstantiatedEncounterEntity } from './types.js';

type EncounterBlueprint = {
  name: string;
  summary: string[];
  moduleState?: Record<string, unknown>;
};

export type EntityInstantiationService = {
  getEntity(entityId: string): InstantiatedEncounterEntity | null;
  listEncounterEntities(encounterId: string): InstantiatedEncounterEntity[];
  instantiate(input: {
    encounterId: string;
    blueprintRef: EntityBlueprintRef;
    displayNameOverride?: string;
    sideKey?: string;
  }): {
    entity: InstantiatedEncounterEntity;
  };
  remove(input: {
    entityId: string;
    reasonCode: string;
  }): {
    entityId: string;
    removedCombatantIds: string[];
  };
};

export function createEntityInstantiationService(input: {
  entities: EncounterEntityRepository;
  resolveBlueprint: (blueprintRef: EntityBlueprintRef) => EncounterBlueprint;
  seedSubjectState: (subject: RuntimeSubjectRef, blueprint: EncounterBlueprint) => void;
  removeCombatantsForSubject: (subject: RuntimeSubjectRef) => string[];
  clearResources: (subject: RuntimeSubjectRef) => void;
  clearEffects: (subject: RuntimeSubjectRef) => void;
}): EntityInstantiationService {
  return {
    getEntity(entityId) {
      return input.entities.get(entityId);
    },
    listEncounterEntities(encounterId) {
      return input.entities.listByEncounter(encounterId);
    },
    instantiate({ encounterId, blueprintRef, displayNameOverride, sideKey }) {
      const blueprint = input.resolveBlueprint(blueprintRef);
      const entity = input.entities.create({
        encounterId,
        blueprintRef,
        displayName: displayNameOverride ?? blueprint.name,
        summary: blueprint.summary,
        ...(sideKey ? { sideKey } : {}),
        moduleState: blueprint.moduleState ?? {},
        status: 'active'
      });

      input.seedSubjectState(
        {
          kind: 'encounter_entity',
          id: entity.id
        },
        blueprint
      );

      return {
        entity
      };
    },
    remove({ entityId }) {
      const entity = input.entities.get(entityId);

      if (!entity) {
        throw new Error(`Encounter entity not found: ${entityId}`);
      }

      const subject = {
        kind: 'encounter_entity',
        id: entityId
      } as const;
      const removedCombatantIds = input.removeCombatantsForSubject(subject);

      input.clearResources(subject);
      input.clearEffects(subject);
      input.entities.markRemoved(entityId);

      return {
        entityId,
        removedCombatantIds
      };
    }
  };
}
