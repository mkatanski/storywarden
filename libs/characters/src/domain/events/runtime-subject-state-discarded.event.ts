import type { RuntimeSubjectRef } from '@storywarden/shared/domain';

/** Every resource and effect of `subject` was discarded, because the subject left play. */
export class RuntimeSubjectStateDiscardedEvent {
  constructor(readonly subject: RuntimeSubjectRef) {}
}
