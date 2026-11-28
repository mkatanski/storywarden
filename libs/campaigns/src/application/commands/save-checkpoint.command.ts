import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Save a checkpoint of the session under `label`, and log it in the session's event log; the
 * result is the checkpoint's id.
 */
export class SaveCheckpointCommand extends Command<string> {
  constructor(
    readonly session: SessionContext,
    readonly label: string
  ) {
    super();
  }
}
