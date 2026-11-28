import type { PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { PreparedPowerState } from '../../domain/owned-collection.types';

/** Input of `PreparedPowerRepository.create`. */
export type CreatePreparedPowerInput = { owner: RuntimeSubjectRef; powerRef: PackScopedRef };

/** The powers each runtime subject has prepared, one row per owner and power. */
export abstract class PreparedPowerRepository {
  /** Prepares the power, unless it is prepared already, and returns the stored row. */
  abstract create(input: CreatePreparedPowerInput): PreparedPowerState;
  abstract get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null;
  /** Ordered by power ref kind, then id. */
  abstract listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[];
  abstract delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void;
}
