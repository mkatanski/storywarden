import { z } from 'zod';
import { ValueObject } from '@storywarden/shared/domain';
import type { EffectDurationDefinition } from '../character-state.types';
import { InvalidEffectDurationError } from '../invalid-effect-duration.error';
import type { RuntimeDuration } from '../runtime-subject-state.types';
import type { ExpiryContext } from './expiry-context';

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

/** What a countdown does to an effect: nothing, end it, or leave it with less to run. */
export type Countdown =
  | { outcome: 'unaffected' }
  | { outcome: 'expired' }
  | { outcome: 'counted_down'; duration: EffectDuration };

/**
 * How long an applied effect still lasts: indefinitely, a positive amount of time in a unit, a
 * positive number of steps of a counter, or until a recovery completes. Time and steps count down
 * against what passes, in the same unit or counter, and the effect expires when nothing remains; a
 * matching completed recovery ends it at once.
 */
export class EffectDuration extends ValueObject<RuntimeDuration> {
  private constructor(value: RuntimeDuration) {
    super(value);
  }

  /** The duration a freshly applied effect starts with, from its definition. */
  static start(definition: EffectDurationDefinition): EffectDuration {
    switch (definition.kind) {
      case 'indefinite':
        return new EffectDuration({ kind: 'indefinite' });
      case 'elapsed_time':
        return new EffectDuration({
          kind: 'elapsed_time',
          unit: definition.unit,
          remaining: definition.amount
        });
      case 'step_count':
        return new EffectDuration({
          kind: 'step_count',
          counter: definition.counter,
          remaining: definition.amount
        });
      case 'until_recovery':
        return new EffectDuration({ kind: 'until_recovery', recoveryId: definition.recoveryId });
    }
  }

  /** The duration, trimmed, or `InvalidEffectDurationError` when `input` has none of the shapes. */
  static parse(input: unknown): EffectDuration {
    const result = runtimeDurationSchema.safeParse(input);

    if (!result.success) {
      throw InvalidEffectDurationError.malformed();
    }

    return new EffectDuration(result.data);
  }

  /** Like `parse`, for a duration stored as JSON; text that is no JSON fails the same way. */
  static parseJson(json: string): EffectDuration {
    let input: unknown;

    try {
      input = JSON.parse(json);
    } catch {
      throw InvalidEffectDurationError.malformed();
    }

    return EffectDuration.parse(input);
  }

  /** What passing `context` does to an effect of this duration. */
  countDown(context: ExpiryContext): Countdown {
    const duration = this.value;
    const passed = context.context;

    if (
      (duration.kind === 'elapsed_time' &&
        passed.kind === 'elapsed_time' &&
        duration.unit === passed.unit) ||
      (duration.kind === 'step_count' &&
        passed.kind === 'step_advanced' &&
        duration.counter === passed.counter)
    ) {
      const remaining = duration.remaining - passed.amount;

      return remaining <= 0
        ? { outcome: 'expired' }
        : { outcome: 'counted_down', duration: new EffectDuration({ ...duration, remaining }) };
    }

    if (
      duration.kind === 'until_recovery' &&
      passed.kind === 'recovery_completed' &&
      duration.recoveryId === passed.recoveryId
    ) {
      return { outcome: 'expired' };
    }

    return { outcome: 'unaffected' };
  }

  /**
   * Whether `next` may replace this duration of an effect with the given definition: an indefinite
   * effect takes no update; time and steps keep their unit or counter and must shrink; an effect
   * that lasts until a recovery keeps that recovery.
   */
  acceptsUpdate(definition: EffectDurationDefinition, next: EffectDuration): boolean {
    const current = this.value;
    const updated = next.value;

    switch (definition.kind) {
      case 'indefinite':
        return false;
      case 'elapsed_time':
        return (
          current.kind === 'elapsed_time' &&
          current.unit === definition.unit &&
          updated.kind === 'elapsed_time' &&
          updated.unit === definition.unit &&
          updated.remaining < current.remaining
        );
      case 'step_count':
        return (
          current.kind === 'step_count' &&
          current.counter === definition.counter &&
          updated.kind === 'step_count' &&
          updated.counter === definition.counter &&
          updated.remaining < current.remaining
        );
      case 'until_recovery':
        return (
          current.kind === 'until_recovery' &&
          current.recoveryId === definition.recoveryId &&
          updated.kind === 'until_recovery' &&
          updated.recoveryId === definition.recoveryId
        );
    }
  }

  /** The duration as results report it and the store keeps it, its keys in a fixed order. */
  toData(): RuntimeDuration {
    const duration = this.value;

    switch (duration.kind) {
      case 'indefinite':
        return { kind: 'indefinite' };
      case 'elapsed_time':
        return { kind: 'elapsed_time', unit: duration.unit, remaining: duration.remaining };
      case 'step_count':
        return { kind: 'step_count', counter: duration.counter, remaining: duration.remaining };
      case 'until_recovery':
        return { kind: 'until_recovery', recoveryId: duration.recoveryId };
    }
  }
}
