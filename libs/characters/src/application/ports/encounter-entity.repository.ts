import type { EncounterEntity } from '../../domain/encounter-entity';
import type {
  EntityBlueprintRef,
  InstantiatedEncounterEntity
} from '../../domain/encounter-entity.types';

/** Input of `EncounterEntityRepository.create`. */
export type CreateEncounterEntityInput = {
  id?: string;
  sessionId: string;
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayName: string;
  summary: string[];
  sideKey?: string;
  moduleState?: Record<string, unknown>;
  status: InstantiatedEncounterEntity['status'];
};

/**
 * The entities instantiated into encounters from compendium blueprints, active or removed, each
 * in the session that instantiated it: the `EncounterEntity` aggregate it loads and saves, and the
 * rows it reads.
 */
export abstract class EncounterEntityRepository {
  /** The entity, or `null` for an unknown id. */
  abstract load(id: string): EncounterEntity | null;
  /** Writes one statement per uncommitted event, in order. */
  abstract save(entity: EncounterEntity): void;
  /** Inserts the entity under `id`, or a new id, and returns the stored row. */
  abstract create(input: CreateEncounterEntityInput): InstantiatedEncounterEntity;
  abstract get(id: string): InstantiatedEncounterEntity | null;
  /** The entity, or `null` when the session instantiated none under the id. */
  abstract getInSession(sessionId: string, id: string): InstantiatedEncounterEntity | null;
  /** Oldest first, removed entities included. */
  abstract listByEncounter(encounterId: string): InstantiatedEncounterEntity[];
  /** The session's entities, in every encounter, oldest first, removed entities included. */
  abstract listBySession(sessionId: string): InstantiatedEncounterEntity[];
  /** Marks the entity removed and returns it, or `null` for an unknown id. */
  abstract markRemoved(id: string): InstantiatedEncounterEntity | null;
}
