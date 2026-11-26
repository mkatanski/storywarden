import type { RuntimeSubjectEffectStateRow } from '../../db/repositories/runtime-subject-effect-repository.js';
import type { EffectDefinition } from '../types.js';
import { normalizeReasonCode } from '../resource-state-service.js';
import { getEffectDefinition } from './definitions.js';
import { assertActiveEffect, normalizeSubject, nowIso } from './effect-rows.js';
import {
  parseEffectExpiryContext,
  parseEffectStateId,
  parseRuntimeDuration,
  parseRuntimeDurationJson
} from './schemas.js';
import type {
  EffectExpiryEvaluation,
  EffectStateDeps,
  EffectStateService,
  ExpireEffectsResult,
  RuntimeDuration
} from './types.js';

function validateAndDedupeEffectStateIds(effectStateIds: string[]) {
  const uniqueEffectStateIds: string[] = [];
  const seen = new Set<string>();

  for (const effectStateId of effectStateIds) {
    const normalizedEffectStateId = parseEffectStateId(effectStateId);

    if (!seen.has(normalizedEffectStateId)) {
      seen.add(normalizedEffectStateId);
      uniqueEffectStateIds.push(normalizedEffectStateId);
    }
  }

  return uniqueEffectStateIds;
}

function validateUniqueDurationUpdates(
  durationUpdates: Array<{ effectStateId: string; duration: unknown }>
) {
  const seen = new Set<string>();

  for (const durationUpdate of durationUpdates) {
    if (seen.has(durationUpdate.effectStateId)) {
      throw new Error(`Duplicate duration update for effect state ${durationUpdate.effectStateId}`);
    }

    seen.add(durationUpdate.effectStateId);
  }

  return durationUpdates;
}

function validateNoExpiryTargetOverlap(input: {
  effectStateIds: string[];
  durationUpdates: Array<{ effectStateId: string }>;
}) {
  const expiringIds = new Set(input.effectStateIds);

  for (const durationUpdate of input.durationUpdates) {
    if (expiringIds.has(durationUpdate.effectStateId)) {
      throw new Error(
        `Effect state ${durationUpdate.effectStateId} cannot be both expired and duration-updated`
      );
    }
  }
}

function assertValidDurationUpdate(input: {
  effect: RuntimeSubjectEffectStateRow;
  duration: RuntimeDuration;
  definitions: Map<string, EffectDefinition>;
}) {
  const definition = getEffectDefinition(input.definitions, input.effect.effectId);
  const currentDuration = parseRuntimeDurationJson(input.effect.durationJson);

  switch (definition.duration.kind) {
    case 'indefinite':
      throw new Error(`Invalid duration update for effect state ${input.effect.id}`);
    case 'elapsed_time':
      if (
        currentDuration.kind !== 'elapsed_time' ||
        currentDuration.unit !== definition.duration.unit ||
        input.duration.kind !== 'elapsed_time' ||
        input.duration.unit !== definition.duration.unit ||
        input.duration.remaining >= currentDuration.remaining
      ) {
        throw new Error(`Invalid duration update for effect state ${input.effect.id}`);
      }
      return;
    case 'step_count':
      if (
        currentDuration.kind !== 'step_count' ||
        currentDuration.counter !== definition.duration.counter ||
        input.duration.kind !== 'step_count' ||
        input.duration.counter !== definition.duration.counter ||
        input.duration.remaining >= currentDuration.remaining
      ) {
        throw new Error(`Invalid duration update for effect state ${input.effect.id}`);
      }
      return;
    case 'until_recovery':
      if (
        currentDuration.kind !== 'until_recovery' ||
        currentDuration.recoveryId !== definition.duration.recoveryId ||
        input.duration.kind !== 'until_recovery' ||
        input.duration.recoveryId !== definition.duration.recoveryId
      ) {
        throw new Error(`Invalid duration update for effect state ${input.effect.id}`);
      }
      return;
    default:
      throw new Error('Unknown effect duration definition');
  }
}

/** Works out which active effects expire and which only count down; writes nothing. */
export function evaluateEffectExpiry(
  deps: Pick<EffectStateDeps, 'effectRepo'>,
  inputValue: Parameters<EffectStateService['evaluateEffectExpiry']>[0]
): EffectExpiryEvaluation {
  const subject = normalizeSubject(inputValue);
  const { context } = inputValue;
  const normalizedContext = parseEffectExpiryContext(context);
  const expiringEffectIds: string[] = [];
  const durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }> = [];

  for (const effect of deps.effectRepo.listActiveBySubject(subject)) {
    const duration = parseRuntimeDurationJson(effect.durationJson);

    if (
      duration.kind === 'elapsed_time' &&
      normalizedContext.kind === 'elapsed_time' &&
      duration.unit === normalizedContext.unit
    ) {
      const remaining = duration.remaining - normalizedContext.amount;

      if (remaining <= 0) {
        expiringEffectIds.push(effect.id);
      } else {
        durationUpdates.push({
          effectStateId: effect.id,
          duration: {
            ...duration,
            remaining
          }
        });
      }

      continue;
    }

    if (
      duration.kind === 'step_count' &&
      normalizedContext.kind === 'step_advanced' &&
      duration.counter === normalizedContext.counter
    ) {
      const remaining = duration.remaining - normalizedContext.amount;

      if (remaining <= 0) {
        expiringEffectIds.push(effect.id);
      } else {
        durationUpdates.push({
          effectStateId: effect.id,
          duration: {
            ...duration,
            remaining
          }
        });
      }

      continue;
    }

    if (
      duration.kind === 'until_recovery' &&
      normalizedContext.kind === 'recovery_completed' &&
      duration.recoveryId === normalizedContext.recoveryId
    ) {
      expiringEffectIds.push(effect.id);
    }
  }

  return { expiringEffectIds, durationUpdates };
}

/** Validates every target first, then writes duration updates and expiries. */
export function expireEffects(
  deps: EffectStateDeps,
  {
    effectStateIds,
    durationUpdates,
    reasonCode
  }: Parameters<EffectStateService['expireEffects']>[0]
): ExpireEffectsResult {
  const normalizedReasonCode = normalizeReasonCode(reasonCode);
  const endedAt = nowIso();
  const normalizedEffectStateIds = validateAndDedupeEffectStateIds(effectStateIds);
  const normalizedDurationUpdates = validateUniqueDurationUpdates(
    durationUpdates.map((update) => ({
      effectStateId: parseEffectStateId(update.effectStateId),
      duration: update.duration
    }))
  );
  validateNoExpiryTargetOverlap({
    effectStateIds: normalizedEffectStateIds,
    durationUpdates: normalizedDurationUpdates
  });
  const validatedDurationUpdates = normalizedDurationUpdates.map((update) => ({
    effectStateId: update.effectStateId,
    duration: parseRuntimeDuration(update.duration)
  }));

  for (const effectStateId of normalizedEffectStateIds) {
    assertActiveEffect(deps.effectRepo.get(effectStateId), effectStateId);
  }

  for (const durationUpdate of validatedDurationUpdates) {
    const effect = assertActiveEffect(
      deps.effectRepo.get(durationUpdate.effectStateId),
      durationUpdate.effectStateId
    );
    assertValidDurationUpdate({
      effect,
      duration: durationUpdate.duration,
      definitions: deps.definitions
    });
  }

  for (const durationUpdate of validatedDurationUpdates) {
    deps.effectRepo.updateDuration({
      id: durationUpdate.effectStateId,
      durationJson: JSON.stringify(durationUpdate.duration)
    });
  }

  for (const effectStateId of normalizedEffectStateIds) {
    deps.effectRepo.updateStatus({
      id: effectStateId,
      status: 'expired',
      endedAt
    });
  }

  return {
    expiredEffectIds: normalizedEffectStateIds,
    durationUpdates: validatedDurationUpdates,
    reasonCode: normalizedReasonCode
  };
}
