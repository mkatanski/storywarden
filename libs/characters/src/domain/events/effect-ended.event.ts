import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeSubjectEffectStatus } from '../runtime-subject-state.types';

/** How an applied effect ended, and when. */
export type EffectEnding = {
  subject: RuntimeSubjectRef;
  effectStateId: string;
  effectId: string;
  /** Removed by a request or a recovery, superseded in its exclusive slot, or expired. */
  status: Exclude<RuntimeSubjectEffectStatus, 'active'>;
  endedAt: string;
  reasonCode: string;
};

/** An active effect of a runtime subject ended, as `ending` describes. */
export class EffectEndedEvent {
  constructor(readonly ending: EffectEnding) {}
}
