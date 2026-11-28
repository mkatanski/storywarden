import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { PowerOfOwnerInput, PreparedPowerState } from '../../domain/owned-collection.types';

/**
 * Prepare a granted power of a character in the session's campaign, log it, and refresh the
 * character's projection.
 */
export class PreparePowerCommand extends Command<PreparedPowerState> {
  constructor(
    readonly session: SessionContext,
    readonly request: PowerOfOwnerInput
  ) {
    super();
  }
}
