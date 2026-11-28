import { z } from 'zod';
import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';

export const runtimeSubjectEffectStatusSchema = z.enum([
  'active',
  'expired',
  'removed',
  'superseded'
]);

/** Where an applied effect is in its life: only `active` effects count. */
export type RuntimeSubjectEffectStatus = z.infer<typeof runtimeSubjectEffectStatusSchema>;

/** One effect applied to a runtime subject, with its runtime duration and state as JSON. */
export type RuntimeSubjectEffectStateRow = {
  id: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  status: RuntimeSubjectEffectStatus;
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** The current and maximum value of one resource of a runtime subject, with its visibility. */
export type RuntimeSubjectResourceStateRow = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};
