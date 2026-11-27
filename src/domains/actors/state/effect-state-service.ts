import { randomUUID } from 'node:crypto';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import { normalizeReasonCode } from './resource-state-service.js';
import type {
  RuntimeSubjectEffectRepository,
  RuntimeSubjectEffectStateRow
} from './runtime-subject-effect-repository.js';
import {
  buildDefinitionMap,
  buildRuntimeDuration,
  getEffectDefinition
} from './effect-state-service/definitions.js';
import { assertActiveEffect, nowIso } from './effect-state-service/effect-rows.js';
import {
  assertValidDurationUpdate,
  evaluateActiveEffectExpiry,
  normalizeExpiryTargets
} from './effect-state-service/expiry.js';
import { parseEffectExpiryContext, parseEffectStateId } from './effect-state-service/schemas.js';
import type {
  ApplyEffectInput,
  ApplyEffectResult,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult,
  RemoveEffectInput,
  RemoveEffectResult
} from './effect-state-service/types.js';
import type { EffectDefinition } from './types.js';

export {
  parseEffectExpiryContext,
  parseEffectStateId,
  parseRuntimeDuration
} from './effect-state-service/schemas.js';
export type {
  ApplyEffectInput,
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult,
  RemoveEffectInput,
  RemoveEffectResult,
  RuntimeDuration
} from './effect-state-service/types.js';

/** The effect rows `EffectStateService` reads and writes. */
type EffectRows = Pick<
  RuntimeSubjectEffectRepository,
  'create' | 'get' | 'listActiveBySubject' | 'updateStatus' | 'updateDuration'
>;

/**
 * Applies, removes and expires the effects of runtime subjects against the campaign's effect
 * definitions. Each definition's exclusive slot and duration decide what an apply supersedes and
 * when an effect expires.
 */
export class EffectStateService {
  private readonly definitions: Map<string, EffectDefinition>;

  constructor(
    private readonly effectRepo: EffectRows,
    effectDefinitions: EffectDefinition[]
  ) {
    this.definitions = buildDefinitionMap(effectDefinitions);
  }

  listEffects(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return this.effectRepo.listActiveBySubject(subject);
  }

  /** Applies an effect, superseding or rejecting on an occupied exclusive slot. */
  applyEffect({ subject, effectId, reasonCode, state }: ApplyEffectInput): ApplyEffectResult {
    const normalizedReasonCode = normalizeReasonCode(reasonCode);
    const definition = getEffectDefinition(this.definitions, effectId);
    const activeEffects = this.effectRepo.listActiveBySubject(subject);
    const conflictingEffect = definition.exclusiveSlotKey
      ? (activeEffects.find((effect) => effect.exclusiveSlotKey === definition.exclusiveSlotKey) ??
        null)
      : null;

    if (conflictingEffect && definition.exclusiveBehavior === 'reject') {
      throw new Error(`Exclusive slot already occupied: ${String(definition.exclusiveSlotKey)}`);
    }

    if (conflictingEffect && definition.exclusiveBehavior === 'supersede') {
      this.effectRepo.updateStatus({
        id: conflictingEffect.id,
        status: 'superseded',
        endedAt: nowIso()
      });
    }

    const effectStateId = randomUUID();
    this.effectRepo.create({
      id: effectStateId,
      subject,
      effectId,
      status: 'active',
      visibility: definition.visibility,
      exclusiveSlotKey: definition.exclusiveSlotKey,
      durationJson: JSON.stringify(buildRuntimeDuration(definition.duration)),
      stateJson: JSON.stringify(state ?? {}),
      appliedAt: nowIso()
    });

    return {
      effectStateId,
      effectId,
      subject,
      changeKind: 'applied' as const,
      status: 'active' as const,
      reasonCode: normalizedReasonCode,
      visibility: definition.visibility,
      ...(conflictingEffect ? { supersededEffectStateId: conflictingEffect.id } : {})
    };
  }

  removeEffect({ effectStateId, reasonCode }: RemoveEffectInput): RemoveEffectResult {
    const normalizedReasonCode = normalizeReasonCode(reasonCode);
    const normalizedEffectStateId = parseEffectStateId(effectStateId);
    const existingEffect = assertActiveEffect(
      this.effectRepo.get(normalizedEffectStateId),
      normalizedEffectStateId
    );

    this.effectRepo.updateStatus({
      id: existingEffect.id,
      status: 'removed',
      endedAt: nowIso()
    });

    return {
      effectStateId: existingEffect.id,
      effectId: existingEffect.effectId,
      subject: existingEffect.subject,
      changeKind: 'removed' as const,
      reasonCode: normalizedReasonCode,
      visibility: existingEffect.visibility
    };
  }

  /** Works out which active effects expire and which only count down; writes nothing. */
  evaluateEffectExpiry({ subject, context }: EvaluateEffectExpiryInput): EffectExpiryEvaluation {
    const normalizedContext = parseEffectExpiryContext(context);

    return evaluateActiveEffectExpiry(
      this.effectRepo.listActiveBySubject(subject),
      normalizedContext
    );
  }

  /** Validates every target first, then writes duration updates and expiries. */
  expireEffects({
    effectStateIds,
    durationUpdates,
    reasonCode
  }: ExpireEffectsInput): ExpireEffectsResult {
    const normalizedReasonCode = normalizeReasonCode(reasonCode);
    const endedAt = nowIso();
    const targets = normalizeExpiryTargets({ effectStateIds, durationUpdates });

    for (const effectStateId of targets.effectStateIds) {
      assertActiveEffect(this.effectRepo.get(effectStateId), effectStateId);
    }

    for (const durationUpdate of targets.durationUpdates) {
      const effect = assertActiveEffect(
        this.effectRepo.get(durationUpdate.effectStateId),
        durationUpdate.effectStateId
      );
      assertValidDurationUpdate({
        effect,
        duration: durationUpdate.duration,
        definitions: this.definitions
      });
    }

    for (const durationUpdate of targets.durationUpdates) {
      this.effectRepo.updateDuration({
        id: durationUpdate.effectStateId,
        durationJson: JSON.stringify(durationUpdate.duration)
      });
    }

    for (const effectStateId of targets.effectStateIds) {
      this.effectRepo.updateStatus({
        id: effectStateId,
        status: 'expired',
        endedAt
      });
    }

    return {
      expiredEffectIds: targets.effectStateIds,
      durationUpdates: targets.durationUpdates,
      reasonCode: normalizedReasonCode
    };
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createEffectStateService(input: {
  effectRepo: EffectRows;
  effectDefinitions: EffectDefinition[];
}): EffectStateService {
  return new EffectStateService(input.effectRepo, input.effectDefinitions);
}
