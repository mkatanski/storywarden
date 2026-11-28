import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { RelationshipStateInput } from '../../domain/narrative-state.types';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';

/**
 * Add a relationship to the session's campaign, or update the one with the same kind and
 * endpoints, and log it in the session's event log.
 */
export class UpsertRelationshipStateCommand extends Command<RelationshipStateRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: RelationshipStateInput
  ) {
    super();
  }
}
