/**
 * A request names a resource, effect or recovery that the campaign's pinned module does not
 * define, or a recovery of the module names a resource or effect it does not define.
 */
export class UnknownDefinitionError extends Error {
  override readonly name = 'UnknownDefinitionError';

  private constructor(message: string) {
    super(message);
  }

  static resource(resourceId: string): UnknownDefinitionError {
    return new UnknownDefinitionError(`Unknown resource definition: ${resourceId}`);
  }

  static effect(effectId: string): UnknownDefinitionError {
    return new UnknownDefinitionError(`Unknown effect definition: ${effectId}`);
  }

  static recovery(recoveryId: string): UnknownDefinitionError {
    return new UnknownDefinitionError(`Unknown recovery definition: ${recoveryId}`);
  }
}
