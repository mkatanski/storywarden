import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { RuntimeSubjectSheets } from '@storywarden/characters';
import type { CheckSubject } from '../domain/check.types';
import { CheckSubjectNotFoundError } from '../domain/check-subject-not-found.error';

/** Shape check only: an unknown kind or id is reported later as "subject not found". */
function isSubjectReference(value: unknown): value is RuntimeSubjectRef {
  return typeof value === 'object' && value !== null && 'kind' in value && 'id' in value;
}

/**
 * Finds the runtime subjects a resolution request names, in the session of the call: its
 * campaign's scoped characters and its own active encounter entities, read through characters'
 * `RuntimeSubjectSheets`.
 */
@Injectable()
export class CheckSubjects {
  constructor(private readonly subjectSheets: RuntimeSubjectSheets) {}

  // A request built outside the typed tool path can lack a valid subject (for example one that
  // names its actor by character id), so the subject is checked as unknown input.
  find(session: SessionContext, subject: unknown): CheckSubject {
    if (!isSubjectReference(subject)) {
      throw new CheckSubjectNotFoundError(null);
    }

    const runtimeSubject = this.subjectSheets.find(session, subject);

    if (!runtimeSubject) {
      throw new CheckSubjectNotFoundError(subject);
    }

    return runtimeSubject;
  }
}
