import type { RuntimeSubjectEffectStateRow } from '../../../infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import type { EffectDefinition } from '../../../domain/character-state.types';
import { getEffectDefinition } from './definitions';
import { parseEffectStateId, parseRuntimeDuration, parseRuntimeDurationJson } from './schemas';
import type {
  EffectExpiryContext,
  EffectExpiryEvaluation,
  ExpireEffectsInput,
  RuntimeDuration
} from './types';

/** The checked targets of one `expireEffects` call. */
export type ExpiryTargets = {
  effectStateIds: string[];
  durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
};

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

export function assertValidDurationUpdate(input: {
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

/** Works out which of the active effects expire in `normalizedContext` and which only count down. */
export function evaluateActiveEffectExpiry(
  activeEffects: RuntimeSubjectEffectStateRow[],
  normalizedContext: EffectExpiryContext
): EffectExpiryEvaluation {
  const expiringEffectIds: string[] = [];
  const durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }> = [];

  for (const effect of activeEffects) {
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

/**
 * Checks and normalizes the targets of an `expireEffects` call before anything is read: ids are
 * trimmed and deduplicated, duration updates must be unique, must not also expire, and must be
 * valid runtime durations.
 */
export function normalizeExpiryTargets({
  effectStateIds,
  durationUpdates
}: Pick<ExpireEffectsInput, 'effectStateIds' | 'durationUpdates'>): ExpiryTargets {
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

  return {
    effectStateIds: normalizedEffectStateIds,
    durationUpdates: validatedDurationUpdates
  };
}
