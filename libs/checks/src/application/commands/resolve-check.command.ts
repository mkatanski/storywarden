import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CheckResolutionRequest, CheckResolutionResult } from '../../domain/check.types';

/** Resolve a check in the session's campaign, and log the result in the session's event log. */
export class ResolveCheckCommand extends Command<CheckResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: CheckResolutionRequest
  ) {
    super();
  }
}
