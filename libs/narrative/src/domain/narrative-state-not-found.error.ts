import type { NarrativeStateType } from './narrative-state.types';

/**
 * A request names a relationship, consequence or thread the campaign does not have. Each lookup
 * has its own factory, and the messages are the texts the GM reads.
 */
export class NarrativeStateNotFoundError extends Error {
  override readonly name = 'NarrativeStateNotFoundError';

  private constructor(message: string) {
    super(message);
  }

  /** The state of `stateType` with id `stateId`. */
  static of(stateType: NarrativeStateType, stateId: string): NarrativeStateNotFoundError {
    return new NarrativeStateNotFoundError(`Narrative ${stateType} not found: ${stateId}`);
  }

  /** The state a resolution names as the replacement of the state it resolves, of any type. */
  static replacement(stateId: string): NarrativeStateNotFoundError {
    return new NarrativeStateNotFoundError(`Replacement narrative state not found: ${stateId}`);
  }

  /** A state of any type, as a narrative influence names it. */
  static ofAnyType(stateId: string): NarrativeStateNotFoundError {
    return new NarrativeStateNotFoundError(`Narrative state not found: ${stateId}`);
  }
}
