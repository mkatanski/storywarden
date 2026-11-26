/**
 * Thrown by `applyChoice` for a creation step that takes a freeform value instead of options.
 * Callers that accept either kind of answer catch it and apply the answer with `applyValue`.
 */
export class CreationStepHasNoOptionsError extends Error {
  readonly stepId: string;

  constructor(stepId: string) {
    super(`Creation step does not support options: ${stepId}`);
    this.name = 'CreationStepHasNoOptionsError';
    this.stepId = stepId;
  }
}
