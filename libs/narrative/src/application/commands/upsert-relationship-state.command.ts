import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { RelationshipStateInput } from '../../domain/narrative-state.types';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';

/**
 * Update the active relationship of the session's campaign with the same kind and endpoints, or
 * add a new one when there is none, and log it in the session's event log. With `supersedes`, end
 * the active one as superseded instead and add a new one that replaces it.
 */
export class UpsertRelationshipStateCommand extends Command<RelationshipStateRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: RelationshipStateInput
  ) {
    super();
  }
}
