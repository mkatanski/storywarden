import { Query } from '@nestjs/cqrs';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';

/** The owned items of a character in the session's campaign, oldest first. */
export class ListOwnedItemsQuery extends Query<OwnedItemInstance[]> {
  constructor(
    readonly session: SessionContext,
    readonly owner: RuntimeSubjectRef
  ) {
    super();
  }
}
