/**
 * A narrative influence cannot be recorded or finalized: the call runs outside a turn, or a
 * pending influence belongs to another policy version than its turn's response.
 */
export class NarrativeInfluenceError extends Error {
  override readonly name = 'NarrativeInfluenceError';

  private constructor(message: string) {
    super(message);
  }

  /** `record_narrative_influence` links the influence to the turn in progress, so it needs one. */
  static withoutTurn(): NarrativeInfluenceError {
    return new NarrativeInfluenceError('record_narrative_influence requires turn metadata');
  }

  /** A pending influence of the turn was recorded under another policy version. */
  static otherPolicyVersion(turnId: string, policyVersionId: number): NarrativeInfluenceError {
    return new NarrativeInfluenceError(
      `Cannot finalize pending narrative influence for turn ${turnId} from policy version ${String(policyVersionId)}`
    );
  }
}
