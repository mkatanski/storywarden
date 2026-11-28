/**
 * A request breaks a rule of the kind it names, as the pinned module defines it: a ref of a kind
 * the role does not take, a visibility the kind does not allow, a value or scope the kind does not
 * take, or a detail its schema rejects. Each rule has its own factory, and the messages are the
 * texts the GM reads.
 */
export class NarrativeKindViolationError extends Error {
  override readonly name = 'NarrativeKindViolationError';

  private constructor(message: string) {
    super(message);
  }

  /** A ref in `role` is of a kind the kind `kindLabel` does not take there. */
  static roleRefKind(
    role: 'source' | 'target' | 'subject',
    kindLabel: string,
    refKind: string
  ): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Invalid ${role} ref kind "${refKind}" for ${kindLabel}`
    );
  }

  /** Neither order of a non-directional relationship's endpoints fits its kind. */
  static endpointKinds(
    kind: string,
    sourceKind: string,
    targetKind: string
  ): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Invalid ref kinds "${sourceKind}" and "${targetKind}" for relationship kind "${kind}"`
    );
  }

  /** The kind keeps its default visibility, or allows only other overrides. */
  static visibilityOverride(): NarrativeKindViolationError {
    return new NarrativeKindViolationError('Invalid visibility override for kind');
  }

  /** A relationship kind without values takes neither a strength nor a rank. */
  static valuesNotAllowed(kind: string): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Relationship kind "${kind}" does not allow numeric or ranked values`
    );
  }

  /** A relationship value the kind's value mode does not take. */
  static valueNotAllowed(
    kind: string,
    field: 'rankKey' | 'strengthValue'
  ): NarrativeKindViolationError {
    return new NarrativeKindViolationError(`Relationship kind "${kind}" does not allow ${field}`);
  }

  /** An integer relationship kind takes whole numbers only. */
  static integerStrength(kind: string): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Relationship kind "${kind}" requires an integer strengthValue`
    );
  }

  /** A consequence scope the kind does not take. */
  static scope(kind: string, scope: string): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Invalid scope "${scope}" for consequence kind "${kind}"`
    );
  }

  /** The kind names a detail schema the module's definitions do not hold. */
  static missingDetailSchema(kind: string, schemaId: string): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Missing detail schema "${schemaId}" for consequence kind "${kind}"`
    );
  }

  /** The detail does not match the kind's detail schema; `errors` lists why. */
  static detail(kind: string, errors: string): NarrativeKindViolationError {
    return new NarrativeKindViolationError(
      `Narrative consequence detail validation failed for kind "${kind}": ${errors}`
    );
  }
}
