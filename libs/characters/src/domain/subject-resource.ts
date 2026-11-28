import { Entity, type Visibility } from '@storywarden/shared/domain';
import { ResourcePool } from './value-objects/resource-pool';

/** One resource of a runtime subject, as its state is stored. */
export type SubjectResourceState = {
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
};

/**
 * One resource a runtime subject holds, named by its definition's id: its pool, and who may see
 * it. Only `RuntimeSubjectState` changes it.
 */
export class SubjectResource extends Entity {
  private constructor(
    resourceId: string,
    readonly pool: ResourcePool,
    readonly visibility: Visibility
  ) {
    super(resourceId);
  }

  static of(state: SubjectResourceState): SubjectResource {
    return new SubjectResource(
      state.resourceId,
      ResourcePool.of(state.currentValue, state.maxValue),
      state.visibility
    );
  }

  /** The same resource holding `pool`. */
  withPool(pool: ResourcePool): SubjectResource {
    return new SubjectResource(this.id, pool, this.visibility);
  }
}
