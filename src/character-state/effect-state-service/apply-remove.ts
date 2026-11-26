import { randomUUID } from 'node:crypto';
import { normalizeReasonCode } from '../resource-state-service.js';
import { buildRuntimeDuration, getEffectDefinition } from './definitions.js';
import { assertActiveEffect, normalizeSubject, nowIso } from './effect-rows.js';
import { parseEffectStateId } from './schemas.js';
import type {
  ApplyEffectResult,
  EffectStateDeps,
  EffectStateService,
  RemoveEffectResult
} from './types.js';

/** Applies an effect, superseding or rejecting on an occupied exclusive slot. */
export function applyEffect(
  deps: EffectStateDeps,
  inputValue: Parameters<EffectStateService['applyEffect']>[0]
): ApplyEffectResult {
  const subject = normalizeSubject(inputValue);
  const { effectId, reasonCode, state } = inputValue;
  const normalizedReasonCode = normalizeReasonCode(reasonCode);
  const definition = getEffectDefinition(deps.definitions, effectId);
  const activeEffects = deps.effectRepo.listActiveBySubject(subject);
  const conflictingEffect = definition.exclusiveSlotKey
    ? (activeEffects.find((effect) => effect.exclusiveSlotKey === definition.exclusiveSlotKey) ??
      null)
    : null;

  if (conflictingEffect && definition.exclusiveBehavior === 'reject') {
    throw new Error(`Exclusive slot already occupied: ${String(definition.exclusiveSlotKey)}`);
  }

  if (conflictingEffect && definition.exclusiveBehavior === 'supersede') {
    deps.effectRepo.updateStatus({
      id: conflictingEffect.id,
      status: 'superseded',
      endedAt: nowIso()
    });
  }

  const effectStateId = randomUUID();
  deps.effectRepo.create({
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
    ...(subject.kind === 'character' ? { characterId: subject.id } : {}),
    changeKind: 'applied' as const,
    status: 'active' as const,
    reasonCode: normalizedReasonCode,
    visibility: definition.visibility,
    ...(conflictingEffect ? { supersededEffectStateId: conflictingEffect.id } : {})
  };
}

export function removeEffect(
  deps: Pick<EffectStateDeps, 'effectRepo'>,
  { effectStateId, reasonCode }: Parameters<EffectStateService['removeEffect']>[0]
): RemoveEffectResult {
  const normalizedReasonCode = normalizeReasonCode(reasonCode);
  const normalizedEffectStateId = parseEffectStateId(effectStateId);
  const existingEffect = assertActiveEffect(
    deps.effectRepo.get(normalizedEffectStateId),
    normalizedEffectStateId
  );

  deps.effectRepo.updateStatus({
    id: existingEffect.id,
    status: 'removed',
    endedAt: nowIso()
  });

  return {
    effectStateId: existingEffect.id,
    effectId: existingEffect.effectId,
    subject: existingEffect.subject,
    ...(existingEffect.subject.kind === 'character'
      ? { characterId: existingEffect.subject.id }
      : {}),
    changeKind: 'removed' as const,
    reasonCode: normalizedReasonCode,
    visibility: existingEffect.visibility
  };
}
