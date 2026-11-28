import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { RecordGmResponseEventIdInput } from '../ports/turn.repository';

/** Link the GM response event to the session's turn in progress, before the turn completes. */
export class RecordGmResponseCommand extends Command<void> {
  constructor(
    readonly session: SessionContext,
    readonly request: RecordGmResponseEventIdInput
  ) {
    super();
  }
}
