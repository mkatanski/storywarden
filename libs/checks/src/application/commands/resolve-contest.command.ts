import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { ContestResolutionRequest, ContestResolutionResult } from '../../domain/check.types';

/** Resolve a contest in the session's campaign, and log the result in the session's event log. */
export class ResolveContestCommand extends Command<ContestResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ContestResolutionRequest
  ) {
    super();
  }
}
