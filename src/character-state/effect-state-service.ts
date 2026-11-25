import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { RuntimeSubjectEffectStateRow } from '../db/repositories/runtime-subject-effect-repository.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import { normalizeReasonCode } from './resource-state-service.js';
import type { EffectDefinition } from './types.js';

export type RuntimeDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };

type EffectRepoLike = {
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

const nonEmptyStringSchema = z.string().trim().min(1);
const positiveIntegerSchema = z.number().finite().int().positive();

const runtimeDurationSchema: z.ZodType<RuntimeDuration> = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('indefinite')
    })
    .strict(),
  z
    .object({
      kind: z.literal('elapsed_time'),
      unit: nonEmptyStringSchema,
      remaining: positiveIntegerSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('step_count'),
      counter: nonEmptyStringSchema,
      remaining: positiveIntegerSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('until_recovery'),
      recoveryId: nonEmptyStringSchema
    })
    .strict()
]);

const effectExpiryContextSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('elapsed_time'),
      unit: nonEmptyStringSchema,
      amount: positiveIntegerSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('step_advanced'),
      counter: nonEmptyStringSchema,
      amount: positiveIntegerSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('recovery_completed'),
      recoveryId: nonEmptyStringSchema
    })
    .strict()
]);

export function parseEffectExpiryContext(input: unknown): EffectExpiryContext {
  const result = effectExpiryContextSchema.safeParse(input);

  if (!result.success) {
    throw new Error('Invalid effect expiry context');
  }

  return result.data;
}

export function parseRuntimeDuration(input: unknown): RuntimeDuration {
  const result = runtimeDurationSchema.safeParse(input);

  if (!result.success) {
    throw new Error('Invalid runtime duration');
  }

  return result.data;
}

function parseRuntimeDurationJson(durationJson: string): RuntimeDuration {
  try {
    return parseRuntimeDuration(JSON.parse(durationJson) as unknown);
  } catch {
    throw new Error('Invalid runtime duration');
  }
}

export function parseEffectStateId(effectStateId: string) {
  const result = nonEmptyStringSchema.safeParse(effectStateId);

  if (!result.success) {
    throw new Error('Invalid effect state id');
  }

  return result.data;
}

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

function buildDefinitionMap(effectDefinitions: EffectDefinition[]) {
  return new Map(effectDefinitions.map((definition) => [definition.id, definition] as const));
}

function normalizeSubject(input: { subject: RuntimeSubjectRef } | { characterId: string }) {
  if ('subject' in input) {
    return input.subject;
  }

  return {
    kind: 'character' as const,
    id: input.characterId
  };
}

function getEffectDefinition(definitions: Map<string, EffectDefinition>, effectId: string) {
  const definition = definitions.get(effectId);

  if (!definition) {
    throw new Error(`Unknown effect definition: ${effectId}`);
  }

  return definition;
}

function buildRuntimeDuration(definition: EffectDefinition['duration']): RuntimeDuration {
  switch (definition.kind) {
    case 'indefinite':
      return { kind: 'indefinite' };
    case 'elapsed_time':
      return {
        kind: 'elapsed_time',
        unit: definition.unit,
        remaining: definition.amount
      };
    case 'step_count':
      return {
        kind: 'step_count',
        counter: definition.counter,
        remaining: definition.amount
      };
    case 'until_recovery':
      return {
        kind: 'until_recovery',
        recoveryId: definition.recoveryId
      };
    default:
      throw new Error('Unknown effect duration definition');
  }
}

function nowIso() {
  return new Date().toISOString();
}

function assertActiveEffect(effect: RuntimeSubjectEffectStateRow | null, effectStateId: string) {
  if (!effect || effect.status !== 'active') {
    throw new Error(`Active effect not found: ${effectStateId}`);
  }

  return effect;
}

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

export function createEffectStateService(input: {
  effectRepo: EffectRepoLike;
  effectDefinitions: EffectDefinition[];
}): EffectStateService {
  const definitions = buildDefinitionMap(input.effectDefinitions);

  return {
    listEffects(subject: RuntimeSubjectRef) {
      return input.effectRepo.listActiveBySubject(subject);
    },
    listCharacterEffects(characterId: string) {
      return input.effectRepo.listActiveBySubject({
        kind: 'character',
        id: characterId
      });
    },
    applyEffect(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { effectId, reasonCode, state } = inputValue;
      const normalizedReasonCode = normalizeReasonCode(reasonCode);
      const definition = getEffectDefinition(definitions, effectId);
      const activeEffects = input.effectRepo.listActiveBySubject(subject);
      const conflictingEffect = definition.exclusiveSlotKey
        ? (activeEffects.find(
            (effect) => effect.exclusiveSlotKey === definition.exclusiveSlotKey
          ) ?? null)
        : null;

      if (conflictingEffect && definition.exclusiveBehavior === 'reject') {
        throw new Error(`Exclusive slot already occupied: ${definition.exclusiveSlotKey}`);
      }

      if (conflictingEffect && definition.exclusiveBehavior === 'supersede') {
        input.effectRepo.updateStatus({
          id: conflictingEffect.id,
          status: 'superseded',
          endedAt: nowIso()
        });
      }

      const effectStateId = randomUUID();
      input.effectRepo.create({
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
    },
    removeEffect({ effectStateId, reasonCode }) {
      const normalizedReasonCode = normalizeReasonCode(reasonCode);
      const normalizedEffectStateId = parseEffectStateId(effectStateId);
      const existingEffect = assertActiveEffect(
        input.effectRepo.get(normalizedEffectStateId),
        normalizedEffectStateId
      );

      input.effectRepo.updateStatus({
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
    },
    evaluateEffectExpiry(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { context } = inputValue;
      const normalizedContext = parseEffectExpiryContext(context);
      const expiringEffectIds: string[] = [];
      const durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }> = [];

      for (const effect of input.effectRepo.listActiveBySubject(subject)) {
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
    },
    expireEffects({ effectStateIds, durationUpdates, reasonCode }) {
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
        assertActiveEffect(input.effectRepo.get(effectStateId), effectStateId);
      }

      for (const durationUpdate of validatedDurationUpdates) {
        const effect = assertActiveEffect(
          input.effectRepo.get(durationUpdate.effectStateId),
          durationUpdate.effectStateId
        );
        assertValidDurationUpdate({
          effect,
          duration: durationUpdate.duration,
          definitions
        });
      }

      for (const durationUpdate of validatedDurationUpdates) {
        input.effectRepo.updateDuration({
          id: durationUpdate.effectStateId,
          durationJson: JSON.stringify(durationUpdate.duration)
        });
      }

      for (const effectStateId of normalizedEffectStateIds) {
        input.effectRepo.updateStatus({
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
  };
}
