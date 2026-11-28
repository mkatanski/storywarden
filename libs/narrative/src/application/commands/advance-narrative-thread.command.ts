import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { NarrativeThreadInput } from '../../domain/narrative-state.types';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';

/**
 * Advance the thread `threadId` names in the session's campaign, or open a thread without one,
 * and log it in the session's event log.
 */
export class AdvanceNarrativeThreadCommand extends Command<NarrativeThreadRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: NarrativeThreadInput
  ) {
    super();
  }
}
