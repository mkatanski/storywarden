import type { ResourceMutationResult } from '../runtime-subject-state.types';

/** A resource of a runtime subject was spent, restored or set: `change` says how, and why. */
export class ResourceStateChangedEvent {
  constructor(readonly change: ResourceMutationResult) {}
}
