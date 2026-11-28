import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import type { NarrativeConsequenceInput } from '../../domain/narrative-state.types';

/** Record a consequence in the session's campaign, and log it in the session's event log. */
export class RecordNarrativeConsequenceCommand extends Command<NarrativeConsequenceRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: NarrativeConsequenceInput
  ) {
    super();
  }
}
