import { z } from 'zod';
import { ValueObject } from '@storywarden/shared/domain';
import type { RecoveryDefinition } from '../character-state.types';
import { RecoveryNotApplicableError } from '../recovery-not-applicable.error';

const recoveryContextSchema = z
  .object({
    elapsed: z
      .object({
        unit: z.string().trim().min(1),
        amount: z.number().int().positive()
      })
      .strict(),
    interrupted: z.boolean()
  })
  .strict();

type RecoveryContextData = z.infer<typeof recoveryContextSchema>;

/**
 * The circumstances of a recovery: how much time passed, in which unit, and whether something
 * interrupted it. A recovery applies only when they meet its definition's requirements.
 */
export class RecoveryContext extends ValueObject<RecoveryContextData> {
  private constructor(value: RecoveryContextData) {
    super(value);
  }

  /** The context, trimmed, or `RecoveryNotApplicableError` when `input` does not have its shape. */
  static parse(input: unknown): RecoveryContext {
    const result = recoveryContextSchema.safeParse(input);

    if (!result.success) {
      throw RecoveryNotApplicableError.invalidContext();
    }

    return new RecoveryContext(result.data);
  }

  /**
   * Throws `RecoveryNotApplicableError` unless the time passed in the recovery's unit, at least its
   * minimum, and, when interruptions invalidate it, without an interruption.
   */
  assertMeets(recovery: RecoveryDefinition): void {
    const { minimumElapsed, interruptionsInvalidate } = recovery.requirements;

    if (minimumElapsed.unit !== this.value.elapsed.unit) {
      throw RecoveryNotApplicableError.unitMismatch(recovery.id);
    }

    if (this.value.elapsed.amount < minimumElapsed.amount) {
      throw RecoveryNotApplicableError.tooShort(recovery.id);
    }

    if (interruptionsInvalidate && this.value.interrupted) {
      throw RecoveryNotApplicableError.interrupted(recovery.id);
    }
  }
}
