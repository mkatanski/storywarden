import type { NarrativeStateType } from './narrative-state.types';

/**
 * A request asks a narrative state or ref for a change its lifecycle does not allow: a field that
 * never changes once the state exists, a terminal status the state's type does not have, or any
 * change of a state or ref that reached the end of its lifecycle. Each rule has its own factory,
 * and the messages are the texts the GM reads.
 */
export class NarrativeLifecycleError extends Error {
  override readonly name = 'NarrativeLifecycleError';

  private constructor(message: string) {
    super(message);
  }

  /** A field that is fixed once the state exists, such as a thread's kind or visibility. */
  static fixedField(
    stateType: 'relationship' | 'thread',
    field: 'kind' | 'subject' | 'target' | 'visibility' | 'promotion',
    stateId: string
  ): NarrativeLifecycleError {
    return new NarrativeLifecycleError(`Cannot change ${stateType} ${field} for ${stateId}`);
  }

  /** A terminal status that states of `stateType` do not have. */
  static terminalStatus(stateType: NarrativeStateType): NarrativeLifecycleError {
    return new NarrativeLifecycleError(`Invalid terminal transition for ${stateType}`);
  }

  /** A resolution names no reason. */
  static missingReasonCode(): NarrativeLifecycleError {
    return new NarrativeLifecycleError('resolveNarrativeState requires a non-empty reasonCode');
  }

  /** A state in a terminal status cannot change again: not advanced, updated or resolved. */
  static terminal(
    action: 'advance' | 'update' | 'resolve',
    stateType: NarrativeStateType,
    stateId: string,
    status: string
  ): NarrativeLifecycleError {
    return new NarrativeLifecycleError(`Cannot ${action} ${stateType} ${stateId}: it is ${status}`);
  }

  /** A resolution names the state it resolves as that state's replacement. */
  static selfReplacement(stateType: NarrativeStateType, stateId: string): NarrativeLifecycleError {
    return new NarrativeLifecycleError(
      `Cannot resolve ${stateType} ${stateId}: a state cannot replace itself`
    );
  }

  /**
   * A relationship's successor has another kind or other endpoints: the relationship that
   * supersedes another keeps its natural key.
   */
  static successorKey(stateId: string): NarrativeLifecycleError {
    return new NarrativeLifecycleError(
      `Cannot supersede relationship ${stateId}: its successor must have the same kind and endpoints`
    );
  }

  /** A retired NPC or location ref stays retired: registering it again does not revive it. */
  static retiredRef(refKind: string, refId: string): NarrativeLifecycleError {
    return new NarrativeLifecycleError(
      `Cannot register narrative ref ${refKind}:${refId}: it is retired`
    );
  }
}
