import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { PowerOfOwnerInput } from '../../domain/owned-collection.types';

/**
 * Unprepare a power of a character in the session's campaign, log it, and refresh the character's
 * projection.
 */
export class UnpreparePowerCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly request: PowerOfOwnerInput
  ) {
    super();
  }
}
