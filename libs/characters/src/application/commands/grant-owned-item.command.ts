import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GrantOwnedItemInput, OwnedItemInstance } from '../../domain/owned-collection.types';

/**
 * Grant an item to a character in the session's campaign, log it, and refresh the character's
 * projection.
 */
export class GrantOwnedItemCommand extends Command<OwnedItemInstance> {
  constructor(
    readonly session: SessionContext,
    readonly request: GrantOwnedItemInput
  ) {
    super();
  }
}
