import type { RuntimeSubjectEffectStateRow } from '../../db/repositories/runtime-subject-effect-repository.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { EffectDefinition } from '../types.js';

export type RuntimeDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };

export type EffectRepoLike = {
  create(input: {
    id: string;
    subject: RuntimeSubjectRef;
    effectId: string;
    status: 'active' | 'expired' | 'removed' | 'superseded';
    visibility: EffectDefinition['visibility'];
    exclusiveSlotKey?: string;
    durationJson: string;
    stateJson: string;
    appliedAt: string;
    endedAt?: string | null;
  }): void;
  get(id: string): RuntimeSubjectEffectStateRow | null;
  listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  updateStatus(input: {
    id: string;
    status: 'active' | 'expired' | 'removed' | 'superseded';
    endedAt?: string | null;
  }): void;
  updateDuration(input: { id: string; durationJson: string }): void;
};

/** What the effect operations read and write through, built once by the service factory. */
export type EffectStateDeps = {
  effectRepo: EffectRepoLike;
  definitions: Map<string, EffectDefinition>;
};

export type ApplyEffectResult = {
  effectStateId: string;
  effectId: string;
  subject: RuntimeSubjectRef;
  characterId?: string;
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
  characterId?: string;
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

export type EffectStateService = {
  listEffects(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  listCharacterEffects(characterId: string): RuntimeSubjectEffectStateRow[];
  applyEffect(
    input:
      | {
          subject: RuntimeSubjectRef;
          effectId: string;
          reasonCode: string;
          state?: Record<string, unknown>;
        }
      | {
          characterId: string;
          effectId: string;
          reasonCode: string;
          state?: Record<string, unknown>;
        }
  ): ApplyEffectResult;
  removeEffect(input: { effectStateId: string; reasonCode: string }): RemoveEffectResult;
  evaluateEffectExpiry(
    input:
      | {
          subject: RuntimeSubjectRef;
          context: EffectExpiryContext;
        }
      | {
          characterId: string;
          context: EffectExpiryContext;
        }
  ): EffectExpiryEvaluation;
  expireEffects(input: {
    effectStateIds: string[];
    durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
    reasonCode: string;
  }): ExpireEffectsResult;
};
