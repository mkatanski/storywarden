import { Query } from '@nestjs/cqrs';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { RuntimeStateReadModel } from '../../domain/read-models/runtime-state.read-model';

/** The live resources and active effects of a subject in the session's campaign. */
export class GetRuntimeStateQuery extends Query<RuntimeStateReadModel> {
  constructor(
    readonly session: SessionContext,
    readonly subject: RuntimeSubjectRef
  ) {
    super();
  }
}
