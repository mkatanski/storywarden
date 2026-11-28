/**
 * The request names a counter, travel pace or rest kind that the cadence definitions of the
 * session's pinned module do not declare. Each kind of definition has its own factory.
 */
export class UnknownCombatDefinitionError extends Error {
  override readonly name = 'UnknownCombatDefinitionError';

  private constructor(
    message: string,
    readonly definitionId: string
  ) {
    super(message);
  }

  static counter(counterKey: string): UnknownCombatDefinitionError {
    return new UnknownCombatDefinitionError(`Unknown cadence counter: ${counterKey}`, counterKey);
  }

  static travelPace(paceId: string): UnknownCombatDefinitionError {
    return new UnknownCombatDefinitionError(`Unknown travel pace: ${paceId}`, paceId);
  }

  static restKind(restKindId: string): UnknownCombatDefinitionError {
    return new UnknownCombatDefinitionError(`Unknown rest kind: ${restKindId}`, restKindId);
  }
}
