import { AggregateRoot, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { EntityBlueprintRef, InstantiatedEncounterEntity } from './encounter-entity.types';
import { EncounterEntityInstantiatedEvent } from './events/encounter-entity-instantiated.event';
import { EncounterEntityRemovedEvent } from './events/encounter-entity-removed.event';

/** Every event `EncounterEntity` applies. */
export type EncounterEntityEvent = EncounterEntityInstantiatedEvent | EncounterEntityRemovedEvent;

/** What a new encounter entity is brought in as, in the session that instantiates it. */
export type NewEncounterEntity = {
  id: string;
  sessionId: string;
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayName: string;
  summary: string[];
  sideKey?: string;
  moduleState: Record<string, unknown>;
};

// The session is fixed at instantiation and scopes every lookup of the entity; no rule of the
// entity reads it, so its state does not keep it.
type EncounterEntityState = Omit<NewEncounterEntity, 'sessionId'> & {
  status: InstantiatedEncounterEntity['status'];
};

/**
 * A creature brought into an encounter from a compendium blueprint: a runtime subject of its own,
 * active until it is removed. Its resources and effects are its `RuntimeSubjectState`, and its
 * combatants are combat's; removing it removes both, which the command does. The repository
 * writes what its events changed.
 */
export class EncounterEntity extends AggregateRoot<EncounterEntityEvent> {
  private state: EncounterEntityState;

  private constructor(state: EncounterEntityState) {
    super(state.id);
    this.state = state;
  }

  /** A new active entity. */
  static instantiate({ sessionId, ...input }: NewEncounterEntity): EncounterEntity {
    const entity = new EncounterEntity({ ...input, status: 'active' });

    entity.apply(
      new EncounterEntityInstantiatedEvent(
        input.id,
        sessionId,
        input.encounterId,
        input.blueprintRef,
        input.displayName,
        input.summary,
        input.sideKey,
        input.moduleState
      )
    );
    return entity;
  }

  /** The entity as the repository stored it. */
  static restore(stored: InstantiatedEncounterEntity): EncounterEntity {
    return new EncounterEntity({
      id: stored.id,
      encounterId: stored.encounterId,
      blueprintRef: stored.blueprintRef,
      displayName: stored.displayName,
      summary: stored.summary,
      ...(stored.sideKey ? { sideKey: stored.sideKey } : {}),
      moduleState: stored.moduleState,
      status: stored.status
    });
  }

  get encounterId(): string {
    return this.state.encounterId;
  }

  get status(): InstantiatedEncounterEntity['status'] {
    return this.state.status;
  }

  /** The entity as a runtime subject, whose state and combatants go with it. */
  get subject(): RuntimeSubjectRef {
    return { kind: 'encounter_entity', id: this.id };
  }

  /**
   * Marks the entity removed for `reasonCode`, once its combatants `removedCombatantIds` left every
   * encounter of its session. A removed entity can be removed again.
   */
  remove(reasonCode: string, removedCombatantIds: string[]): void {
    this.apply(
      new EncounterEntityRemovedEvent(this.id, this.encounterId, reasonCode, removedCombatantIds)
    );
  }

  protected onEncounterEntityRemovedEvent(): void {
    this.state = { ...this.state, status: 'removed' };
  }
}
