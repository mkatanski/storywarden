import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { NarrativeRefRow } from '../../domain/narrative-ref.types';
import type { RegisterNarrativeRefInput } from '../../domain/narrative-state.types';

/**
 * Register an NPC or location in the session's campaign, or refresh the one registered, and log
 * it in the session's event log.
 */
export class RegisterNarrativeRefCommand extends Command<NarrativeRefRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: RegisterNarrativeRefInput
  ) {
    super();
  }
}
