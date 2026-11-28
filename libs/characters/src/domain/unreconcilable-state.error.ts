/**
 * A subject's runtime state holds resources or active effects that the pinned module no longer
 * defines, so it cannot be brought in line with the module.
 */
export class UnreconcilableStateError extends Error {
  override readonly name = 'UnreconcilableStateError';

  private constructor(message: string) {
    super(message);
  }

  static orphanedResources(resourceIds: readonly string[]): UnreconcilableStateError {
    return new UnreconcilableStateError(
      `Cannot reconcile runtime resources without definitions: ${resourceIds.join(', ')}`
    );
  }

  static orphanedEffects(effectIds: readonly string[]): UnreconcilableStateError {
    return new UnreconcilableStateError(
      `Cannot reconcile active effects without definitions: ${effectIds.join(', ')}`
    );
  }
}
