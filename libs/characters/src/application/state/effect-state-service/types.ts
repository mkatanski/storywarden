import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { EffectDefinition } from '../../../domain/character-state.types';

export type RuntimeDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };

export type ApplyEffectResult = {
  effectStateId: string;
  effectId: string;
  subject: RuntimeSubjectRef;
  changeKind: 'applied';
  status: 'active';
  reasonCode: string;
  visibility: EffectDefinition['visibility'];
  supersededEffectStateId?: string;
};

export type RemoveEffectResult = {
  effectStateId: string;
  effectId: string;
  subject: RuntimeSubjectRef;
  changeKind: 'removed';
  reasonCode: string;
  visibility: EffectDefinition['visibility'];
};

export type EffectExpiryContext =
  | { kind: 'elapsed_time'; unit: string; amount: number }
  | { kind: 'step_advanced'; counter: string; amount: number }
  | { kind: 'recovery_completed'; recoveryId: string };

export type EffectExpiryEvaluation = {
  expiringEffectIds: string[];
  durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
};

export type ExpireEffectsResult = {
  expiredEffectIds: string[];
  durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
  reasonCode: string;
};

/** Input of `EffectStateService.applyEffect`. */
export type ApplyEffectInput = {
  subject: RuntimeSubjectRef;
  effectId: string;
  reasonCode: string;
  state?: Record<string, unknown>;
};

/** Input of `EffectStateService.removeEffect`. */
export type RemoveEffectInput = { effectStateId: string; reasonCode: string };

/** Input of `EffectStateService.evaluateEffectExpiry`. */
export type EvaluateEffectExpiryInput = {
  subject: RuntimeSubjectRef;
  context: EffectExpiryContext;
};

/** Input of `EffectStateService.expireEffects`. */
export type ExpireEffectsInput = {
  effectStateIds: string[];
  durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
  reasonCode: string;
};
