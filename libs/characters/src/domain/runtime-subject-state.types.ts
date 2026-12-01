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

/**
 * The parts of a character's sheet a resource's initial and maximum value can point into. An
 * encounter entity's sheet has the same parts: its module state and its derived cache.
 */
export type CharacterSheetView = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

/**
 * What bringing a subject's resources in line with the pinned module and its sheet changed: the
 * resources it initialized, and the existing ones whose value it clamped, whose maximum changed
 * and whose visibility changed.
 */
export type ResourceReconciliation = {
  initializedResources: string[];
  clampedResources: Array<{
    resourceId: string;
    fromCurrentValue: number;
    toCurrentValue: number;
  }>;
  maxValueChangedResources: Array<{
    resourceId: string;
    fromMaxValue: number;
    toMaxValue: number;
  }>;
  visibilityChangedResources: Array<{
    resourceId: string;
    fromVisibility: Visibility;
    toVisibility: Visibility;
  }>;
};

/** A character's reconciliation: what it changed, and `trigger`, what asked for it. */
export type CharacterStateReconciliation = {
  trigger: 'created' | 'imported' | 'reloaded' | 'startup' | 'runtime_collection_mutated';
} & ResourceReconciliation;

/** How long an applied effect still lasts. */
export type RuntimeDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };

/** What passed: time, a step of a counter such as a combat round, or a completed recovery. */
export type EffectExpiryContext =
  | { kind: 'elapsed_time'; unit: string; amount: number }
  | { kind: 'step_advanced'; counter: string; amount: number }
  | { kind: 'recovery_completed'; recoveryId: string };

/** A change of one resource of a runtime subject: its values before and after, and why. */
export type ResourceMutationResult = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  changeKind: 'spent' | 'restored' | 'set';
  before: {
    currentValue: number;
    maxValue: number;
  };
  after: {
    currentValue: number;
    maxValue: number;
  };
  reasonCode: string;
  visibility: Visibility;
};

export type ApplyEffectResult = {
  effectStateId: string;
  effectId: string;
  subject: RuntimeSubjectRef;
  changeKind: 'applied';
  status: 'active';
  reasonCode: string;
  visibility: Visibility;
  supersededEffectStateId?: string;
};

export type RemoveEffectResult = {
  effectStateId: string;
  effectId: string;
  subject: RuntimeSubjectRef;
  changeKind: 'removed';
  reasonCode: string;
  visibility: Visibility;
};

/** One effect's runtime duration after a countdown. */
export type EffectDurationUpdate = { effectStateId: string; duration: RuntimeDuration };

export type EffectExpiryEvaluation = {
  expiringEffectIds: string[];
  durationUpdates: EffectDurationUpdate[];
};

export type ExpireEffectsResult = {
  expiredEffectIds: string[];
  durationUpdates: EffectDurationUpdate[];
  reasonCode: string;
};

export type RecoveryApplicationResult = {
  subject: RuntimeSubjectRef;
  recoveryId: string;
  reasonCode: string;
  resourceChanges: ResourceMutationResult[];
  effectChanges: RemoveEffectResult[];
};

/** A request to spend or restore an amount of a subject's resource. */
export type ResourceAmountChangeInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

/** A request to set a subject's resource to an exact value. */
export type SetResourceValueInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  value: number;
  reasonCode: string;
};

/** A request to apply a module-defined effect to a subject, with its starting state. */
export type ApplyEffectInput = {
  subject: RuntimeSubjectRef;
  effectId: string;
  reasonCode: string;
  state?: Record<string, unknown>;
};

/** A request to remove one active effect. */
export type RemoveEffectInput = { effectStateId: string; reasonCode: string };

/** A request to work out which of a subject's active effects expire in `context`. */
export type EvaluateEffectExpiryInput = {
  subject: RuntimeSubjectRef;
  context: EffectExpiryContext;
};

/** A request to expire effects and count others down, usually what an evaluation found. */
export type ExpireEffectsInput = {
  effectStateIds: string[];
  durationUpdates: EffectDurationUpdate[];
  reasonCode: string;
};

/** A request to apply a module-defined recovery. The context is checked when it is applied. */
export type ApplyRecoveryInput = {
  subject: RuntimeSubjectRef;
  recoveryId: string;
  context: unknown;
  reasonCode: string;
};
