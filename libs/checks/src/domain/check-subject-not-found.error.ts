import type { RuntimeSubjectRef } from '@storywarden/shared/domain';

function messageFor(subject: RuntimeSubjectRef | null): string {
  if (subject === null) {
    return 'Resolution subject not found: invalid subject reference';
  }

  return subject.kind === 'character'
    ? `Resolution character not found: ${subject.id}`
    : `Resolution subject not found: ${subject.kind}:${subject.id}`;
}

/**
 * A resolution request names a subject the campaign does not have, or does not name it with a
 * subject reference at all (`subject` is then null).
 */
export class CheckSubjectNotFoundError extends Error {
  override readonly name = 'CheckSubjectNotFoundError';

  constructor(readonly subject: RuntimeSubjectRef | null) {
    super(messageFor(subject));
  }
}
