import { z } from 'zod';
import { ValueObject } from '@storywarden/shared/domain';
import { InvalidEffectRequestError } from '../invalid-effect-request.error';
import type { EffectExpiryContext } from '../runtime-subject-state.types';

const nonEmptyStringSchema = z.string().trim().min(1);
const positiveIntegerSchema = z.number().int().positive();

const expiryContextSchema = z.discriminatedUnion('kind', [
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

/**
 * What passed, against which applied effects count down: a positive amount of time in a unit, a
 * positive number of steps of a counter, or a completed recovery.
 */
export class ExpiryContext extends ValueObject<EffectExpiryContext> {
  private constructor(value: EffectExpiryContext) {
    super(value);
  }

  /** The context, trimmed, or `InvalidEffectRequestError` when `input` is none of the three. */
  static parse(input: unknown): ExpiryContext {
    const result = expiryContextSchema.safeParse(input);

    if (!result.success) {
      throw InvalidEffectRequestError.expiryContext();
    }

    return new ExpiryContext(result.data);
  }

  get context(): EffectExpiryContext {
    return this.value;
  }
}
