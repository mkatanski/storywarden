import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  NarrativeStateRow,
  PromoteNarrativeStateInput
} from '../../domain/narrative-state.types';

/**
 * Move a relationship, consequence or thread of the session's campaign into another promotion
 * tier, and log it in the session's event log.
 */
export class PromoteNarrativeStateCommand extends Command<NarrativeStateRow> {
  constructor(
    readonly session: SessionContext,
    readonly request: PromoteNarrativeStateInput
  ) {
    super();
  }
}
