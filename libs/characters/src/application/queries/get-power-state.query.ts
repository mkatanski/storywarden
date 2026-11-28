import { Query } from '@nestjs/cqrs';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { PowerStateView } from '../../domain/owned-collection.types';

/** The granted and the prepared powers of a character in the session's campaign. */
export class GetPowerStateQuery extends Query<PowerStateView> {
  constructor(
    readonly session: SessionContext,
    readonly owner: RuntimeSubjectRef
  ) {
    super();
  }
}
