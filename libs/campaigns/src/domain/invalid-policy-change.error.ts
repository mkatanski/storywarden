/**
 * A policy change names a path or a value the campaign policy cannot take. Each rule has its own
 * factory, and the messages are the texts the owner reads.
 */
export class InvalidPolicyChangeError extends Error {
  override readonly name = 'InvalidPolicyChangeError';

  private constructor(message: string) {
    super(message);
  }

  /** The new value is empty. */
  static emptyValue(): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError('Policy value cannot be empty');
  }

  /** The path names no field. */
  static emptyPath(): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError('Policy path cannot be empty');
  }

  /** The path starts at the schema version or the version, which no change may set. */
  static readOnlyPath(path: string): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError(`Policy path is read-only: ${path}`);
  }

  /** The path leads through a value that is not an object, or to a field the policy lacks. */
  static invalidPath(path: string): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError(`Invalid policy path: ${path}`);
  }
}
