import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  NarrativeStateResolution,
  ResolveNarrativeStateInput
} from '../../domain/narrative-state.types';

/**
 * Move a relationship, consequence or thread of the session's campaign into a terminal status,
 * and log the transition in the session's event log.
 */
export class ResolveNarrativeStateCommand extends Command<NarrativeStateResolution> {
  constructor(
    readonly session: SessionContext,
    readonly request: ResolveNarrativeStateInput
  ) {
    super();
  }
}
