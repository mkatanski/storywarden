import type { RecoveryApplicationResult } from '../runtime-subject-state.types';

/**
 * A module-defined recovery was applied to a runtime subject. Its resource and effect changes are
 * events of their own, before this one.
 */
export class RecoveryAppliedEvent {
  constructor(readonly result: RecoveryApplicationResult) {}
}
