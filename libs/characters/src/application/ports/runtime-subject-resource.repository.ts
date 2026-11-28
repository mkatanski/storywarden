import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';

/** Input of `RuntimeSubjectResourceRepository.upsert`. */
export type UpsertRuntimeSubjectResourceInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
};

/** The current and maximum value of each resource of each runtime subject, with its visibility. */
export abstract class RuntimeSubjectResourceRepository {
  /** Inserts the subject's resource row, or replaces its values and visibility. */
  abstract upsert(input: UpsertRuntimeSubjectResourceInput): void;
  abstract get(
    subject: RuntimeSubjectRef,
    resourceId: string
  ): RuntimeSubjectResourceStateRow | null;
  /** Ordered by resource id. */
  abstract listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[];
  abstract deleteBySubject(subject: RuntimeSubjectRef): void;
}
