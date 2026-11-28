import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeDuration } from '../runtime-subject-state.types';

/** An active effect of `subject` counted down and runs on with `duration`. */
export class EffectDurationChangedEvent {
  constructor(
    readonly subject: RuntimeSubjectRef,
    readonly effectStateId: string,
    readonly duration: RuntimeDuration,
    readonly reasonCode: string
  ) {}
}
