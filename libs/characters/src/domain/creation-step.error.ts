/** A creation draft cannot take an answer for a step: the step, the option or the value is wrong. */
export class CreationStepError extends Error {
  override readonly name = 'CreationStepError';

  private constructor(message: string) {
    super(message);
  }

  /** A draft takes an answer only for the step it is at. */
  static notAtStep(stepId: string): CreationStepError {
    return new CreationStepError(`Creation draft is not at step "${stepId}"`);
  }

  static unknownStep(stepId: string): CreationStepError {
    return new CreationStepError(`Unknown creation step: ${stepId}`);
  }

  /** An answer names one of the step's options, which the error lists. */
  static unknownOption(stepId: string, optionId: string, optionIds: string[]): CreationStepError {
    return new CreationStepError(
      `Unknown option "${optionId}" for step "${stepId}"; choose one of: ${optionIds.join(', ')}`
    );
  }

  /** A step with options takes one of them, not a freeform value. */
  static freeformNotAccepted(stepId: string): CreationStepError {
    return new CreationStepError(`Creation step does not accept freeform values: ${stepId}`);
  }

  /** A step that takes a freeform value needs a target to write it to. */
  static missingTarget(stepId: string): CreationStepError {
    return new CreationStepError(`Creation step is missing a target: ${stepId}`);
  }
}
