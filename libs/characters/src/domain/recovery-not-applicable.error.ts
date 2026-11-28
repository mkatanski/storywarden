/** A recovery's context does not meet the requirements of its definition. */
export class RecoveryNotApplicableError extends Error {
  override readonly name = 'RecoveryNotApplicableError';

  private constructor(message: string) {
    super(message);
  }

  /** The context does not say how much time passed in which unit, and whether it was interrupted. */
  static invalidContext(): RecoveryNotApplicableError {
    return new RecoveryNotApplicableError('Invalid recovery context');
  }

  static unitMismatch(recoveryId: string): RecoveryNotApplicableError {
    return new RecoveryNotApplicableError(`Recovery unit mismatch for ${recoveryId}`);
  }

  static tooShort(recoveryId: string): RecoveryNotApplicableError {
    return new RecoveryNotApplicableError(
      `Recovery minimum elapsed time not met for ${recoveryId}`
    );
  }

  static interrupted(recoveryId: string): RecoveryNotApplicableError {
    return new RecoveryNotApplicableError(`Recovery interrupted: ${recoveryId}`);
  }
}
