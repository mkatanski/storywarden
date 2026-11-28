/**
 * The subject has no runtime state for the resource: the module defines it, but the subject's
 * resources were never initialized with it.
 */
export class ResourceStateNotFoundError extends Error {
  override readonly name = 'ResourceStateNotFoundError';

  /** `subject` is the subject as `kind:id`. */
  constructor(subject: string, resourceId: string) {
    super(`Missing runtime resource row for subject ${subject} and resource ${resourceId}`);
  }
}
