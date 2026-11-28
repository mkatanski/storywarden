import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';

/** The runtime state of each subject, its resources and active effects, loaded and saved whole. */
export abstract class RuntimeSubjectStateRepository {
  /** The subject's resources and active effects; empty for a subject that holds none. */
  abstract load(subject: RuntimeSubjectRef): RuntimeSubjectState;
  /**
   * Writes what each event the state applied since it was loaded changed, in the order it applied
   * them. The events stay uncommitted: the caller commits them once its transaction committed.
   */
  abstract save(state: RuntimeSubjectState): void;
}
