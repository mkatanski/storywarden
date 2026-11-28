import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { RulesSectionResult } from '../../domain/rules-lookup.types';

/**
 * Look up the rules sections that match `query` in the rules pack of the module the session's
 * campaign is pinned to, and log the lookup in the session's event log.
 */
export class LookUpRulesCommand extends Command<RulesSectionResult[]> {
  constructor(
    readonly session: SessionContext,
    readonly query: string
  ) {
    super();
  }
}
