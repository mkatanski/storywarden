import { z } from 'zod';
import type { EffectExpiryContext, RuntimeDuration } from './types.js';

const nonEmptyStringSchema = z.string().trim().min(1);
const positiveIntegerSchema = z.number().int().positive();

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

export function parseRuntimeDurationJson(durationJson: string): RuntimeDuration {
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
