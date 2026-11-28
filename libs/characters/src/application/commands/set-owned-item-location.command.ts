import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  OwnedItemInstance,
  SetOwnedItemLocationInput
} from '../../domain/owned-collection.types';

/**
 * Move an owned item of a character in the session's campaign, log the move, and refresh the
 * character's projection.
 */
export class SetOwnedItemLocationCommand extends Command<OwnedItemInstance> {
  constructor(
    readonly session: SessionContext,
    readonly request: SetOwnedItemLocationInput
  ) {
    super();
  }
}
