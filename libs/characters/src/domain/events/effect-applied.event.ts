import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';
import type { RuntimeDuration } from '../runtime-subject-state.types';

/** What an effect application records: the new effect, and the one it superseded. */
export type EffectApplication = {
  subject: RuntimeSubjectRef;
  effectStateId: string;
  effectId: string;
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  duration: RuntimeDuration;
  state: Record<string, unknown>;
  appliedAt: string;
  reasonCode: string;
  supersededEffectStateId: string | null;
};

/** A module-defined effect was applied to a runtime subject, as `application` describes. */
export class EffectAppliedEvent {
  constructor(readonly application: EffectApplication) {}
}
