import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';
import type { RuntimeSubjectEffectStatus } from '../runtime-subject-state.types';

/**
 * A runtime subject's live state as the GM reads it: every resource, and every active effect with
 * its duration and state as stored.
 */
export type RuntimeStateReadModel = {
  subject: RuntimeSubjectRef;
  resources: Array<{
    subject: RuntimeSubjectRef;
    resourceId: string;
    currentValue: number;
    maxValue: number;
    visibility: Visibility;
  }>;
  effects: Array<{
    id: string;
    subject: RuntimeSubjectRef;
    effectId: string;
    status: RuntimeSubjectEffectStatus;
    visibility: Visibility;
    durationJson: string;
    stateJson: string;
    /** Only an effect that holds an exclusive slot has one, last. */
    exclusiveSlotKey?: string;
  }>;
};
