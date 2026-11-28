import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SaveResolutionRequest, SaveResolutionResult } from '../../domain/check.types';

/** Resolve a save in the session's campaign, and log the result in the session's event log. */
export class ResolveSaveCommand extends Command<SaveResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: SaveResolutionRequest
  ) {
    super();
  }
}
