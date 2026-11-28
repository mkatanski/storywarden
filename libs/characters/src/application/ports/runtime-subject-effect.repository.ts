import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';
import type {
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus
} from '../../domain/runtime-subject-state.types';

/** Input of `RuntimeSubjectEffectRepository.create`. */
export type CreateRuntimeSubjectEffectInput = {
  id: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  status: RuntimeSubjectEffectStatus;
  visibility: Visibility;
  exclusiveSlotKey?: string;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt?: string | null;
};

/** Input of `RuntimeSubjectEffectRepository.updateStatus`. */
export type UpdateRuntimeSubjectEffectStatusInput = {
  id: string;
  status: RuntimeSubjectEffectStatus;
  endedAt?: string | null;
};

/** Input of `RuntimeSubjectEffectRepository.updateDuration`. */
export type UpdateRuntimeSubjectEffectDurationInput = {
  id: string;
  durationJson: string;
};

/**
 * Every effect applied to a runtime subject, active or ended, with its runtime duration and state
 * as JSON.
 */
export abstract class RuntimeSubjectEffectRepository {
  abstract create(input: CreateRuntimeSubjectEffectInput): void;
  abstract updateStatus(input: UpdateRuntimeSubjectEffectStatusInput): void;
  abstract updateDuration(input: UpdateRuntimeSubjectEffectDurationInput): void;
  abstract get(id: string): RuntimeSubjectEffectStateRow | null;
  /** Ordered by application time, then id. */
  abstract listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  /** The subject's `active` effects, ordered by application time, then id. */
  abstract listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  abstract deleteBySubject(subject: RuntimeSubjectRef): void;
}
