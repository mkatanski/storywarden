import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { CombatantRemoval } from '../ports/combatant-removal.port';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { EncounterEntitySeeder } from '../ports/encounter-entity-seeder.port';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from '../ports/runtime-subject-resource.repository';
import { CompendiumBlueprints } from './compendium-blueprints';
import type {
  EntityBlueprintRef,
  InstantiatedEncounterEntity
} from '../../domain/encounter-entity.types';

export type InstantiateEncounterEntityInput = {
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayNameOverride?: string;
  sideKey?: string;
};

export type RemoveEncounterEntityInput = { entityId: string; reasonCode: string };

/**
 * Instantiates encounter entities from the compendium blueprints of the campaign's pinned module,
 * and removes them again together with their combatants and subject-scoped state.
 */
@Injectable()
export class EntityInstantiationService {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly blueprints: CompendiumBlueprints,
    private readonly combatants: CombatantRemoval,
    private readonly resources: RuntimeSubjectResourceRepository,
    private readonly effects: RuntimeSubjectEffectRepository,
    // Nothing binds the seeder, and an optional parameter's type, a union with `undefined`, does
    // not name its token in the decorator metadata.
    @Optional()
    @Inject(EncounterEntitySeeder)
    private readonly seeder?: EncounterEntitySeeder
  ) {}

  getEntity(entityId: string): InstantiatedEncounterEntity | null {
    return this.entities.get(entityId);
  }

  listEncounterEntities(encounterId: string): InstantiatedEncounterEntity[] {
    return this.entities.listByEncounter(encounterId);
  }

  instantiate(
    campaign: CampaignContext,
    { encounterId, blueprintRef, displayNameOverride, sideKey }: InstantiateEncounterEntityInput
  ): {
    entity: InstantiatedEncounterEntity;
  } {
    const blueprint = this.blueprints.resolve(campaign, blueprintRef);
    const entity = this.entities.create({
      encounterId,
      blueprintRef,
      displayName: displayNameOverride ?? blueprint.name,
      summary: blueprint.summary,
      ...(sideKey ? { sideKey } : {}),
      moduleState: blueprint.moduleState ?? {},
      status: 'active'
    });

    this.seeder?.seed(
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
    const entity = this.entities.get(entityId);

    if (!entity) {
      throw new Error(`Encounter entity not found: ${entityId}`);
    }

    const subject = {
      kind: 'encounter_entity',
      id: entityId
    } as const;
    const removedCombatantIds = this.combatants.removeSubjectCombatants(
      entity.encounterId,
      subject
    );

    this.resources.deleteBySubject(subject);
    this.effects.deleteBySubject(subject);
    this.entities.markRemoved(entityId);

    return {
      entityId,
      removedCombatantIds
    };
  }
}
