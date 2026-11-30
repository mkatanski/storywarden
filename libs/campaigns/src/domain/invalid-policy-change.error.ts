/**
 * A policy change names a path or a value the campaign policy cannot take. Each rule has its own
 * factory, and the messages are the texts the owner reads.
 */
export class InvalidPolicyChangeError extends Error {
  override readonly name = 'InvalidPolicyChangeError';

  /**
   * @param path The path the change is refused for, so a caller can name the paths it may take
   *   instead; null when the path is fine and the value is at fault.
   */
  private constructor(
    message: string,
    readonly path: string | null
  ) {
    super(message);
  }

  /** The new value is empty. */
  static emptyValue(): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError('Policy value cannot be empty', null);
  }

  /** The path names no field. */
  static emptyPath(): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError('Policy path cannot be empty', '');
  }

  /** The path starts at the schema version or the version, which no change may set. */
  static readOnlyPath(path: string): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError(`Policy path is read-only: ${path}`, path);
  }

  /** The path leads through a value that is not an object, or to a field the policy lacks. */
  static invalidPath(path: string): InvalidPolicyChangeError {
    return new InvalidPolicyChangeError(`Invalid policy path: ${path}`, path);
  }
}
